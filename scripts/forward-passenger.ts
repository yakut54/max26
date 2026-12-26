import { readFile } from "node:fs/promises";
import { chromium, type Page, type BrowserContext } from "playwright";
import { catalog, db, workspace } from "./catalog.ts";

import { stableValue } from "./max-ready.ts";
import { loadAgentPrompt } from "./agent-prompt.ts";
import {
  fingerprint,
  listingWindow,
  messageTime,
  parseTrip,
  selectTrip,
  type Message,
  type Trip,
} from "./passenger.ts";
import { formatTime } from "./scheduler.ts";

const sources = [
  { id: "/-70946073315842", name: "ПОПУТЧИК КРАСНОЯРСК ТЫВА" },
  { id: "/-70995754060290", name: "Попутчик Красноярск Абакан Минусинск" },
];
const sourceFlag = process.argv.find((arg) => arg.startsWith("--source="));
function getSource() {
  const selected = sourceFlag
    ? sources.find((chat) => chat.id === sourceFlag.slice(9))
    : sources[0];
  if (!selected) throw Error("Неизвестный источник.");
  return selected;
}
const source = getSource();
const recipient = { id: "/577002098", name: "Дмитрий" };
const scope = [workspace, recipient.id, source.id];

async function openChat(
  context: BrowserContext,
  chat: typeof source,
  account?: string,
) {
  const tabName = "max26-listings-" + chat.id.slice(1);
  let page: Page | undefined;
  for (const candidate of context.pages()) {
    if (
      candidate.url() === "https://web.max.ru" + chat.id &&
      (await candidate.evaluate(() => window.name)) === tabName
    ) {
      page = candidate;
      break;
    }
  }
  if (!page) {
    page = await context.newPage();
    page.setDefaultTimeout(5000);
    if (account) {
      await page.goto("https://web.max.ru/:settings/profile", {
        waitUntil: "domcontentloaded",
      });
      await page.getByText(account, { exact: true }).waitFor();
    }
    await page.goto("https://web.max.ru" + chat.id, {
      waitUntil: "domcontentloaded",
    });
    await page.evaluate((name) => {
      window.name = name;
    }, tabName);
  }
  page.setDefaultTimeout(5000);
  const main = page.getByRole("main");
  await main
    .getByRole("button", {
      name: "Open " + chat.name + "'s profile",
      exact: true,
    })
    .waitFor();
  await main
    .locator("[data-window-chat-key] [data-bubbles-variant]")
    .first()
    .waitFor();
  const bottom = main.getByRole("button", { name: /Scroll to.*end/i });
  if (await bottom.isVisible()) await bottom.click();
  await bottom.waitFor({ state: "hidden" });
  if (new URL(page.url()).pathname !== chat.id)
    throw Error("Открыт другой чат.");
  return page;
}

async function readMessages(page: Page, incoming: boolean): Promise<Message[]> {
  const messages = await page
    .locator("main [data-window-chat-key]")
    .evaluateAll(
      (elements, { incoming, limit }) =>
        elements
          .filter((el) => el.querySelector("[data-bubbles-variant]"))
          .slice(incoming ? -limit : 0)
          .map((el) => {
            const body = el
              .querySelector("[data-message-markup]")
              ?.cloneNode(true) as HTMLElement | undefined;
            for (const node of body?.querySelectorAll<HTMLElement>(
              "[data-lexical-emoji], img",
            ) ?? []) {
              const emoji =
                node.dataset.lexicalEmoji ||
                (node instanceof HTMLImageElement ? node.alt : "");
              node.replaceWith(emoji);
            }
            for (const line of body?.querySelectorAll("br") ?? [])
              line.replaceWith("\n");
            return {
              key: el.getAttribute("data-window-chat-key")!,
              text: body?.textContent?.trim() ?? "",
              images: Array.from(
                el.querySelectorAll<HTMLImageElement>("button.tile img"),
              ).map((img) => img.currentSrc || img.src),
              clock:
                el.querySelector(
                  '[data-message-double-click-ignore] span[role="button"]',
                )?.textContent ?? "",
              forwarded: /Forwarded:|Переслано/i.test(el.textContent ?? ""),
              match: !!el.querySelector(
                '[data-bubbles-variant="' +
                  (incoming ? "incoming" : "outgoing") +
                  '"]',
              ),
            };
          }),
      { incoming, limit: listingWindow },
    );
  const now = Date.now();
  return messages
    .filter((m) => m.match && m.text)
    .map((m) => ({
      key: m.key,
      text: m.text,
      forwarded: m.forwarded,
      images: m.images,
      at:
        messageTime(m.key, m.clock, now) ??
        (/^-\d{13}$/.test(m.key) ? -Number(m.key) : undefined),
    }));
}

async function getImages(page: Page, message: Message) {
  const images = [];
  for (const src of message.images ?? []) {
    const url = new URL(src);
    if (url.origin !== "https://i.oneme.ru")
      throw Error("Источник изображения не подтверждён.");
    const response = await page
      .context()
      .request.get(src, { timeout: 5000, maxRedirects: 0 });
    try {
      const type = response.headers()["content-type"]?.split(";")[0];
      const bytes = await response.body();
      if (
        !response.ok() ||
        !["image/jpeg", "image/png", "image/webp"].includes(type) ||
        !bytes.length
      )
        throw Error("MAX не вернул изображение объявления.");
      images.push({ type, data: bytes.toString("base64") });
    } finally {
      await response.dispose();
    }
  }
  return images;
}

async function prepareMessage(
  page: Page,
  message: Message,
  images: Awaited<ReturnType<typeof getImages>>,
) {
  const main = page.getByRole("main");
  const box = main.getByRole("textbox");
  const readDraft = () =>
    box.evaluate((el) => {
      function read(node: Node): string {
        if (node.nodeType === 3) return node.textContent ?? "";
        if (node.nodeName === "BR") return "\n";
        if (node instanceof HTMLImageElement)
          return node.dataset.lexicalEmoji ?? node.alt;
        return (
          (node as HTMLElement).dataset?.lexicalEmoji ??
          Array.from(node.childNodes).map(read).join("")
        );
      }
      const blocks = Array.from(el.childNodes);
      if (
        blocks.length &&
        blocks.every((node) => node.nodeName === "P" || node.nodeName === "DIV")
      ) {
        return blocks
          .map((node) => {
            const block = node as HTMLElement;
            return block.childNodes.length === 1 &&
              block.firstChild?.nodeName === "BR"
              ? ""
              : read(block);
          })
          .join("\n");
      }
      return read(el);
    });
  const send = main.getByRole("button", { name: "Send message", exact: true });
  const current = (await readDraft()).trim();
  const attachmentsPresent = await main
    .getByRole("button", { name: "Delete attachment" })
    .count();
  if (
    new URL(page.url()).pathname !== recipient.id ||
    !(await box.isEditable()) ||
    attachmentsPresent
  )
    throw Error("Проверьте адрес или вложение в переписке.");
  if (current === message.text && !images.length) return send;
  if (current) throw Error("Проверьте адрес или черновик в переписке.");
  await box.focus();
  if (images.length) {
    await box.evaluate((el, photos) => {
      const transfer = new DataTransfer();
      for (const [index, photo] of photos.entries()) {
        const data = Uint8Array.from(atob(photo.data), (byte) =>
          byte.charCodeAt(0),
        );
        transfer.items.add(
          new File([data], "photo-" + index + "." + photo.type.split("/")[1], {
            type: photo.type,
          }),
        );
      }
      el.dispatchEvent(
        new ClipboardEvent("paste", {
          clipboardData: transfer,
          bubbles: true,
          cancelable: true,
        }),
      );
    }, images);
    const attachments = main.getByRole("button", {
      name: "Delete attachment",
      exact: true,
    });
    await attachments.first().waitFor({ timeout: 4000 });
    if ((await attachments.count()) !== images.length)
      throw Error("Не все изображения добавлены.");
  }
  await box.evaluate((el, text) => {
    const transfer = new DataTransfer();
    transfer.setData("text/plain", text);
    el.dispatchEvent(
      new ClipboardEvent("paste", {
        clipboardData: transfer,
        bubbles: true,
        cancelable: true,
      }),
    );
  }, message.text);
  await send.waitFor();
  const draft = await readDraft();
  if (
    draft.trim() !== message.text ||
    new URL(page.url()).pathname !== recipient.id
  )
    throw Error("Текст черновика отличается от объявления.");
  return send;
}

async function run() {
  const started = performance.now();
  const elapsed = () =>
    ((performance.now() - started) / 1000).toFixed(1) + " с";
  if (!loadAgentPrompt()) throw Error("Промпт пуст.");
  const settings = await catalog();
  if (
    !settings?.chats.some((c) => c.id === source.id && c.name === source.name)
  )
    throw Error("Источник не найден.");
  await db.query(
    await readFile(new URL("./002-forward.sql", import.meta.url), "utf8"),
  );
  const client = await db.connect();
  const lock = [workspace, recipient.id].join(":");
  try {
    const result = await client.query(
      "SELECT pg_try_advisory_lock(hashtextextended($1,0)) AS locked",
      [lock],
    );
    if (!result.rows[0].locked) throw Error("Пересылка уже выполняется.");
    await client.query(
      "DELETE FROM max26_forward WHERE workspace=$1 AND recipient=$2 AND state='confirmed' AND created_at < now() - interval '48 hours'",
      [workspace, recipient.id],
    );
    const records = await client.query(
      "SELECT trip,state,message_text FROM max26_forward WHERE workspace=$1 AND recipient=$2",
      [workspace, recipient.id],
    );
    if (records.rows.some((r) => r.state === "pending"))
      throw Error("Предыдущая пересылка требует сверки.");
    const browser = await chromium.connectOverCDP("http://127.0.0.1:9222");
    const context = browser.contexts()[0];
    try {
      const page = await openChat(context, source, settings.account);
      let messages = await readMessages(page, true);
      console.log("Источник готов", elapsed());
      const known = records.rows.map((r) => r.trip as Trip);
      const sentTexts = new Set(records.rows.map((r) => r.message_text));
      const withImage = process.argv.includes("--image");
      let trip = selectTrip(
        messages.filter((m) => !sentTexts.has(m.text)),
        known,
        Date.now(),
        withImage,
      );
      if (!trip && process.argv.includes("--wait")) {
        const last = messages.at(-1)?.key;
        const deadline = performance.now() + 55000;
        while (!trip && performance.now() < deadline) {
          const next = await page
            .waitForFunction(
              (key) => {
                const list = document.querySelectorAll(
                  "main [data-window-chat-key] [data-bubbles-variant]",
                );
                return (
                  list[list.length - 1]
                    ?.closest("[data-window-chat-key]")
                    ?.getAttribute("data-window-chat-key") !== key
                );
              },
              messages.at(-1)?.key ?? last,
              {
                timeout: Math.max(1, deadline - performance.now()),
                polling: 500,
              },
            )
            .then(
              () => true,
              () => false,
            );
          if (!next) break;
          messages = await readMessages(page, true);
          trip = selectTrip(
            messages.filter((m) => !sentTexts.has(m.text)),
            known,
            Date.now(),
            withImage,
          );
        }
      }
      if (!trip)
        return console.log(
          "За последние " +
            listingWindow +
            " сообщений новых подходящих заявок нет.",
        );
      console.log(
        trip.route,
        formatTime(trip.start),
        "—",
        formatTime(trip.end),
      );
      const message = messages.find((m) => m.key === trip!.key)!;
      console.log(
        "Изображений",
        message.images?.length ?? 0,
        "Эмодзи",
        message.text.match(/\p{Extended_Pictographic}/gu)?.length ?? 0,
      );
      if (!process.argv.includes("--send"))
        return console.log("Проверка без пересылки.");
      const inbox = await openChat(context, recipient);
      const previous = await readMessages(inbox, false);
      for (const message of previous) {
        const sent = parseTrip(message, Date.now());
        if (sent) known.push(sent);
      }
      if (
        previous.some((m) => fingerprint(m.text) === trip!.fingerprint) ||
        selectTrip([message], known, Date.now(), withImage)?.key !== trip.key
      )
        return console.log(
          "В переписке уже есть эта поездка. Повтор пропущен.",
        );
      const images = await getImages(page, message);
      const send = await prepareMessage(inbox, message, images);
      if (Date.now() >= trip.start) throw Error("Время выезда уже наступило.");
      const args = [...scope, trip.key];
      await client.query(
        "INSERT INTO max26_forward(workspace,recipient,source_chat,source_key,fingerprint,trip,state,message_text) VALUES($1,$2,$3,$4,$5,$6,'pending',$7)",
        [...args, trip.fingerprint, trip, message.text],
      );
      await send.click();
      console.log("Отправлено", elapsed());
      const oldKeys = new Set(previous.map((m) => m.key));
      const confirmed = await stableValue(
        async () => {
          if (!inbox || new URL(inbox.url()).pathname !== recipient.id)
            throw Error("Открыта другая переписка.");
          const matches = (await readMessages(inbox, false)).filter(
            (m) =>
              !oldKeys.has(m.key) &&
              m.text.replace(/\s+/gu, "") ===
                message.text.replace(/\s+/gu, "") &&
              m.images?.length === images.length,
          );
          return matches.length === 1 ? matches[0].key : undefined;
        },
        120,
        7000,
      );
      await client.query(
        "UPDATE max26_forward SET state='confirmed' WHERE workspace=$1 AND recipient=$2 AND source_chat=$3 AND source_key=$4",
        args,
      );
      console.log("Пересылка Дмитрию подтверждена.", confirmed, elapsed());
    } finally {
      await browser.close();
    }
  } finally {
    await client
      .query("SELECT pg_advisory_unlock(hashtextextended($1,0))", [lock])
      .catch(() => {});
    client.release();
  }
}

if (import.meta.main) {
  try {
    await run();
  } catch (error) {
    console.error(
      error instanceof Error
        ? error.message.split("\n").slice(0, 3).join("\n")
        : "Ошибка пересылки.",
    );
    process.exitCode = 1;
  } finally {
    await db.end();
  }
}
