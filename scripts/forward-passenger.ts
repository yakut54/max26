import { readFile } from "node:fs/promises";
import { chromium, type Page } from "playwright";
import { catalog, db, workspace } from "./catalog.ts";
import { history } from "./chat-history.ts";
import { waitForChat, stableValue } from "./max-ready.ts";
import { loadAgentPrompt } from "./agent-prompt.ts";
import { fingerprint, parseTrip, selectTrip, type Message, type Trip } from "./passenger.ts";
import { formatTime } from "./scheduler.ts";

const source = { id: "/-70946073315842", name: "ПОПУТЧИК КРАСНОЯРСК ТЫВА" };
const recipient = { id: "/577002098", name: "Дмитрий" };
const scope = [workspace, recipient.id, source.id];

async function openChat(page: Page, chat: typeof source) {
  await page.goto("https://web.max.ru" + chat.id, { waitUntil: "domcontentloaded" });
  const main = page.getByRole("main");
  await main.getByRole("button", { name: "Open " + chat.name + "'s profile", exact: true }).waitFor();
  await waitForChat(page, chat.id);
  const bottom = main.getByRole("button", { name: /Scroll to.*end/i });
  if (await bottom.isVisible()) await bottom.click();
  await bottom.waitFor({ state: "hidden" });
  await waitForChat(page, chat.id);
}

async function readMessages(page: Page, incoming: boolean): Promise<Message[]> {
  const rows = await history(page);
  const times = new Map(rows.map(row => [row.key, row.minute]));
  const messages = await page.locator("main [data-window-chat-key]").evaluateAll((elements, incoming) =>
    elements.filter(el => el.querySelector("[data-bubbles-variant]")).slice(incoming ? -10 : 0).map(el => ({
      key: el.getAttribute("data-window-chat-key")!,
      text: el.querySelector("[data-message-markup]")?.textContent ?? "",
      forwarded: /Forwarded:|Переслано/i.test(el.textContent ?? ""),
      match: !!el.querySelector('[data-bubbles-variant="' + (incoming ? "incoming" : "outgoing") + '"]'),
    })), incoming);
  return messages.filter(m => m.match && m.text).map(m => ({ ...m, at: times.get(m.key) }));
}

async function prepareForward(page: Page, trip: Trip) {
  if (!/^-?\d+$/.test(trip.key)) throw Error("Неизвестный идентификатор сообщения.");
  const row = page.locator('main [data-window-chat-key="' + trip.key + '"]');
  const bubble = row.locator('[data-bubbles-variant="incoming"]');
  const action = row.getByRole("button", { name: "Message actions", exact: true });
  const forward = page.getByText("Forward", { exact: true });
  if (fingerprint(await row.locator("[data-message-markup]").textContent() ?? "") !== trip.fingerprint)
    throw Error("Объявление изменилось.");
  const bounds = await bubble.boundingBox();
  if (!bounds) throw Error("Сообщение недоступно.");
  await bubble.click({ button: "right", position: { x: Math.min(80, bounds.width / 2), y: Math.min(85, bounds.height / 2) } });
  await action.or(forward).first().waitFor();
  for (let attempt = 0; attempt < 2 && !await forward.isVisible(); attempt++) {
    await action.click({ timeout: 2500 });
    await forward.waitFor({ timeout: 900 }).catch(() => {});
  }
  await forward.click();
  await page.locator("input[placeholder*=chats]").fill(recipient.name);
  const option = page.getByRole("option", { name: recipient.name });
  await option.waitFor();
  const matching = await option.evaluateAll((options, name) => options.filter(el => {
    const container = document.getElementById(el.getAttribute("aria-labelledby") ?? "");
    return container?.querySelector(".name")?.textContent?.trim() === name;
  }).map(el => el.getAttribute("aria-labelledby")), recipient.name);
  if (matching.length !== 1) throw Error("Получатель неоднозначен.");
  const selected = page.locator('button[role="option"][aria-labelledby="' + matching[0] + '"]');
  await selected.click();
  const send = page.getByRole("button", { name: "Send message", exact: true });
  await send.waitFor();
  const checked = page.locator('button[role="option"][aria-selected="true"]');
  const confirmedName = await checked.evaluateAll(options => options.map(el =>
    document.getElementById(el.getAttribute("aria-labelledby") ?? "")?.querySelector(".name")?.textContent?.trim()));
  if (confirmedName.length !== 1 || confirmedName[0] !== recipient.name || new URL(page.url()).pathname !== source.id)
    throw Error("Получатель не подтверждён.");
  return send;
}

async function run() {
  if (!loadAgentPrompt()) throw Error("Промпт пуст.");
  const settings = await catalog();
  if (!settings?.chats.some(c => c.id === source.id && c.name === source.name)) throw Error("Источник не найден.");
  await db.query(await readFile(new URL("./002-forward.sql", import.meta.url), "utf8"));
  const client = await db.connect();
  const lock = scope.join(":");
  try {
    await client.query("SELECT pg_advisory_lock(hashtextextended($1,0))", [lock]);
    const records = await client.query("SELECT trip,state FROM max26_forward WHERE workspace=$1 AND recipient=$2 AND source_chat=$3", scope);
    if (records.rows.some(r => r.state === "pending")) throw Error("Предыдущая пересылка требует сверки.");
    const browser = await chromium.connectOverCDP("http://127.0.0.1:9222");
    const page = await browser.contexts()[0].newPage();
    page.setDefaultTimeout(8000);
    try {
      await page.goto("https://web.max.ru/", { waitUntil: "domcontentloaded" });
      const nav = page.getByRole("navigation");
      await nav.getByRole("button", { name: "Settings", exact: true }).click();
      await page.getByText(settings.account, { exact: true }).waitFor();
      await nav.getByRole("button", { name: /^All/ }).click();
      await openChat(page, recipient);
      const previous = await readMessages(page, false);
      const known = records.rows.map(r => r.trip as Trip);
      for (const message of previous) {
        const trip = parseTrip(message, Date.now());
        if (trip) known.push(trip);
      }
      await openChat(page, source);
      const messages = await readMessages(page, true);
      const trip = selectTrip(messages, known, Date.now());
      if (!trip) return console.log("За последние 10 сообщений новых подходящих заявок нет.");
      console.log(trip.route, formatTime(trip.start), "—", formatTime(trip.end));
      if (!process.argv.includes("--send")) return console.log("Проверка без пересылки.");
      const send = await prepareForward(page, trip);
      if (Date.now() >= trip.start) throw Error("Время выезда уже наступило.");
      const args = [...scope, trip.key];
      await client.query("INSERT INTO max26_forward(workspace,recipient,source_chat,source_key,fingerprint,trip,state) VALUES($1,$2,$3,$4,$5,$6,'pending')", [...args, trip.fingerprint, trip]);
      await send.click();
      await openChat(page, recipient);
      const oldKeys = new Set(previous.map(m => m.key));
      const confirmed = await stableValue(async () => {
        const matches = (await readMessages(page, false)).filter(m => !oldKeys.has(m.key) && fingerprint(m.text) === trip.fingerprint);
        return matches.length === 1 ? matches[0].key : undefined;
      }, 200, 10000);
      await client.query("UPDATE max26_forward SET state='confirmed' WHERE workspace=$1 AND recipient=$2 AND source_chat=$3 AND source_key=$4", args);
      console.log("Пересылка Дмитрию подтверждена.", confirmed);
    } finally {
      await page.close().catch(() => {});
      await browser.close();
    }
  } finally {
    await client.query("SELECT pg_advisory_unlock(hashtextextended($1,0))", [lock]).catch(() => {});
    client.release();
  }
}

if (import.meta.main) {
  try {
    await run();
  } catch (error) {
    console.error(error instanceof Error ? error.message.split("\n").slice(0, 3).join("\n") : "Ошибка пересылки.");
    process.exitCode = 1;
  } finally {
    await db.end();
  }
}
