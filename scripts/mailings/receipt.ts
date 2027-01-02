import type { BrowserContext, Page } from "playwright";
import { history } from "../max/chat-history.ts";
import { readMessages } from "../max/max-messages.ts";
import { editorText } from "../max/max-editor.ts";
import { loadListingMedia } from "../max/message-media.ts";
import { waitForContent } from "../max/max-ready.ts";
import { waitForDom } from "../max/dom-events.ts";
import { check } from "./publication-guard.ts";

type Expected = { text: string; bold: number };

export async function findMailingReceipt(page: Page, chatId: string, post: Expected, startedAt: number,
  previous: ReadonlySet<string> = new Set()) {
  const main = page.getByRole("main");
  const urls = post.text.match(/https?:\/\/[^\s<>]+/gu) ?? [];
  const row = await waitForDom(main, async () => {
    await check(page);
    if (new URL(page.url()).pathname !== chatId) throw Error("Открыт другой чат.");
    const matches = [];
    for (const item of await history(page)) {
      if (!item.outgoing || !item.media || item.bold !== post.bold || previous.has(item.key)) continue;
      const at = /^-\d{13}$/.test(item.key) ? -Number(item.key) : item.minute;
      if (!at || at < startedAt || at > startedAt + 120000) continue;
      const [message] = await readMessages(page, false, 1, item.key);
      if (!message || message.at !== at || message.photoCount !== 1 ||
          editorText(message.text) !== editorText(post.text).trim()) continue;
      if (!urls.every(url => message.links?.some(link => link.href === new URL(url).href))) continue;
      matches.push({ key: item.key, at });
    }
    if (matches.length > 1) throw Error("MAX показал несколько одинаковых постов.");
    return matches[0];
  }, { quiet: 250, timeout: 7000 });
  const media = await loadListingMedia(page, row.key, 1);
  if (media.state !== "ready" || media.images.length !== 1) throw Error("MAX не загрузил фото публикации.");
  if (new URL(page.url()).pathname !== chatId) throw Error("Открыт другой чат.");
  return row;
}

export async function readMailingReceipt(context: BrowserContext, chatId: string, post: Expected, startedAt: number) {
  const page = await context.newPage();
  try {
    await page.goto("https://web.max.ru" + chatId, { waitUntil: "domcontentloaded", timeout: 12000 });
    await page.evaluate(() => { window.name = "max26-listings-review"; });
    await waitForContent(page.getByRole("main"), "source");
    return await findMailingReceipt(page, chatId, post, startedAt);
  } finally {
    await page.close().catch(() => {});
  }
}
