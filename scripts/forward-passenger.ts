import { readFile } from "node:fs/promises";
import { chromium, type Page, type BrowserContext } from "playwright";
import { catalog, db, workspace } from "./catalog.ts";

import { stableValue } from "./max-ready.ts";
import { loadAgentPrompt } from "./agent-prompt.ts";
import { fingerprint, messageTime, parseTrip, selectTrip, type Message, type Trip } from "./passenger.ts";
import { formatTime } from "./scheduler.ts";

const source = { id: "/-70946073315842", name: "ПОПУТЧИК КРАСНОЯРСК ТЫВА" };
const recipient = { id: "/577002098", name: "Дмитрий" };
const scope = [workspace, recipient.id, source.id];

async function openChat(context: BrowserContext, chat: typeof source, account?: string) {
  const tabName = "max26-listings-" + chat.id.slice(1);
  let page: Page | undefined;
  for (const candidate of context.pages()) {
    if (candidate.url() === "https://web.max.ru" + chat.id &&
        await candidate.evaluate(() => window.name) === tabName) {
      page = candidate;
      break;
    }
  }
  if (!page) {
    page = await context.newPage();
    page.setDefaultTimeout(5000);
    if (account) {
      await page.goto("https://web.max.ru/:settings/profile", { waitUntil: "domcontentloaded" });
      await page.getByText(account, { exact: true }).waitFor();
    }
    await page.goto("https://web.max.ru" + chat.id, { waitUntil: "domcontentloaded" });
    await page.evaluate(name => { window.name = name; }, tabName);
  }
  page.setDefaultTimeout(5000);
  const main = page.getByRole("main");
  await main.getByRole("button", { name: "Open " + chat.name + "'s profile", exact: true }).waitFor();
  await main.locator("[data-window-chat-key] [data-bubbles-variant]").first().waitFor();
  const bottom = main.getByRole("button", { name: /Scroll to.*end/i });
  if (await bottom.isVisible()) await bottom.click();
  await bottom.waitFor({ state: "hidden" });
  if (new URL(page.url()).pathname !== chat.id) throw Error("Открыт другой чат.");
  return page;
}

async function readMessages(page: Page, incoming: boolean): Promise<Message[]> {
  const messages = await page.locator("main [data-window-chat-key]").evaluateAll((elements, incoming) =>
    elements.filter(el => el.querySelector("[data-bubbles-variant]")).slice(incoming ? -10 : 0).map(el => ({
      key: el.getAttribute("data-window-chat-key")!,
      text: el.querySelector("[data-message-markup]")?.textContent?.trim() ?? "",
      clock: el.querySelector('[data-message-double-click-ignore] span[role="button"]')?.textContent ?? "",
      forwarded: /Forwarded:|Переслано/i.test(el.textContent ?? ""),
      match: !!el.querySelector('[data-bubbles-variant="' + (incoming ? "incoming" : "outgoing") + '"]'),
    })), incoming);
  const now = Date.now();
  return messages.filter(m => m.match && m.text).map(m => ({
    key: m.key, text: m.text, forwarded: m.forwarded,
    at: messageTime(m.key, m.clock, now) ?? (/^-\d{13}$/.test(m.key) ? -Number(m.key) : undefined),
  }));
}

async function prepareText(page: Page, message: Message) {
  const main = page.getByRole("main");
  const box = main.getByRole("textbox");
  if (new URL(page.url()).pathname !== recipient.id || !await box.isEditable() ||
      (await box.innerText()).trim() || await main.getByRole("button", { name: "Delete attachment" }).count())
    throw Error("Проверьте адрес или черновик в переписке.");
  await box.focus();
  await box.evaluate((el, text) => {
    const transfer = new DataTransfer();
    transfer.setData("text/plain", text);
    el.dispatchEvent(new ClipboardEvent("paste", { clipboardData: transfer, bubbles: true, cancelable: true }));
  }, message.text);
  const send = main.getByRole("button", { name: "Send message", exact: true });
  await send.waitFor();
  const draft = await box.evaluate(el => {
    function read(node: Node): string {
      if (node.nodeType === 3) return node.textContent ?? "";
      if (node.nodeName === "BR") return "\n";
      return (node as HTMLElement).dataset?.lexicalEmoji ?? Array.from(node.childNodes).map(read).join("");
    }
    return read(el);
  });
  if (fingerprint(draft) !== fingerprint(message.text) || new URL(page.url()).pathname !== recipient.id)
    throw Error("Текст черновика отличается от объявления.");
  return send;
}

async function run() {
  const started = performance.now();
  const elapsed = () => ((performance.now() - started) / 1000).toFixed(1) + " с";
  if (!loadAgentPrompt()) throw Error("Промпт пуст.");
  const settings = await catalog();
  if (!settings?.chats.some(c => c.id === source.id && c.name === source.name)) throw Error("Источник не найден.");
  await db.query(await readFile(new URL("./002-forward.sql", import.meta.url), "utf8"));
  const client = await db.connect();
  const lock = scope.join(":");
  try {
    const result = await client.query("SELECT pg_try_advisory_lock(hashtextextended($1,0)) AS locked", [lock]);
    if (!result.rows[0].locked) throw Error("Пересылка уже выполняется.");
    const records = await client.query("SELECT trip,state FROM max26_forward WHERE workspace=$1 AND recipient=$2 AND source_chat=$3", scope);
    if (records.rows.some(r => r.state === "pending")) throw Error("Предыдущая пересылка требует сверки.");
    const browser = await chromium.connectOverCDP("http://127.0.0.1:9222");
    const context = browser.contexts()[0];
    try {
      const page = await openChat(context, source, settings.account);
      let messages = await readMessages(page, true);
      console.log("Источник готов", elapsed());
      const known = records.rows.map(r => r.trip as Trip);
      let trip = selectTrip(messages, known, Date.now());
      if (!trip && process.argv.includes("--wait")) {
        const last = messages.at(-1)?.key;
        const deadline = performance.now() + 55000;
        while (!trip && performance.now() < deadline) {
          const next = await page.waitForFunction(key => {
            const list = document.querySelectorAll("main [data-window-chat-key] [data-bubbles-variant]");
            return list[list.length - 1]?.closest("[data-window-chat-key]")?.getAttribute("data-window-chat-key") !== key;
          }, messages.at(-1)?.key ?? last, { timeout: Math.max(1, deadline - performance.now()), polling: 500 })
            .then(() => true, () => false);
          if (!next) break;
          messages = await readMessages(page, true);
          trip = selectTrip(messages, known, Date.now());
        }
      }
      if (!trip) return console.log("За последние 10 сообщений новых подходящих заявок нет.");
      console.log(trip.route, formatTime(trip.start), "—", formatTime(trip.end));
      if (!process.argv.includes("--send")) return console.log("Проверка без пересылки.");
      const inbox = await openChat(context, recipient);
      const previous = await readMessages(inbox, false);
      for (const message of previous) {
        const sent = parseTrip(message, Date.now());
        if (sent) known.push(sent);
      }
      if (previous.some(m => fingerprint(m.text) === trip!.fingerprint) ||
        selectTrip(messages, known, Date.now())?.key !== trip.key)
        return console.log("В переписке уже есть эта поездка. Повтор пропущен.");
      const message = messages.find(m => m.key === trip!.key)!;
      const send = await prepareText(inbox, message);
      if (Date.now() >= trip.start) throw Error("Время выезда уже наступило.");
      const args = [...scope, trip.key];
      await client.query("INSERT INTO max26_forward(workspace,recipient,source_chat,source_key,fingerprint,trip,state) VALUES($1,$2,$3,$4,$5,$6,'pending')", [...args, trip.fingerprint, trip]);
      await send.click();
      console.log("Отправлено", elapsed());
      const oldKeys = new Set(previous.map(m => m.key));
      const confirmed = await stableValue(async () => {
        if (!inbox || new URL(inbox.url()).pathname !== recipient.id) throw Error("Открыта другая переписка.");
        const matches = (await readMessages(inbox, false)).filter(m => !oldKeys.has(m.key) && fingerprint(m.text) === trip!.fingerprint);
        return matches.length === 1 ? matches[0].key : undefined;
      }, 120, 7000);
      await client.query("UPDATE max26_forward SET state='confirmed' WHERE workspace=$1 AND recipient=$2 AND source_chat=$3 AND source_key=$4", args);
      console.log("Пересылка Дмитрию подтверждена.", confirmed, elapsed());
    } finally {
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
