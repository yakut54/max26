import type { Page } from "playwright";
import { messageTime } from "../passenger/trip-time.ts";
import { type Message } from "../passenger/passenger.ts";

// MAX can return CRLF in a message and LF for the same line break in its editor.
export function normalizeLineBreaks(text: string) {
  return text.replace(/\r\n?/g, "\n");
}

export async function readMessages(page: Page, incoming: boolean|"channel", limit: number, key?: string): Promise<Message[]> {
  const messages = await page
    .locator("main [data-window-chat-key]")
    .evaluateAll(
      (elements, { incoming, limit, key }) =>
        elements
          .filter((el) => key ? el.getAttribute("data-window-chat-key") === key : el.querySelector("[data-bubbles-variant]"))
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
              links: Array.from(body?.querySelectorAll("a[href]") ?? [])
                .filter(node => (node as HTMLAnchorElement).protocol !== "tel:")
                .map(node => ({
                text: node.textContent?.trim() ?? "",
                href: (node as HTMLAnchorElement).href,
                })),
              images: Array.from(
                el.querySelectorAll<HTMLImageElement>("button.tile img"),
              ).map((img) => img.currentSrc || img.src),
              photoCount: el.querySelectorAll("button.tile").length,
              clock:
                el.querySelector(
                  '[data-message-double-click-ignore] span[role="button"]',
                )?.textContent ?? "",
              forwarded: /Forwarded:|Переслано/i.test(el.textContent ?? ""),
              match: !!key || incoming==="channel" || !!el.querySelector(
                '[data-bubbles-variant="' +
                  (incoming ? "incoming" : "outgoing") +
                  '"]',
              ),
            };
          }),
      { incoming, limit, key },
    );
  const now = Date.now();
  return messages
    .filter((m) => m.match && (m.text || m.photoCount))
    .map((m) => ({
      key: m.key,
      text: normalizeLineBreaks(m.text),
      links: m.links,
      forwarded: m.forwarded,
      images: m.images,
      photoCount: m.photoCount,
      at:
        messageTime(m.key, m.clock, now) ??
        (/^-\d{13}$/.test(m.key) ? -Number(m.key) : undefined),
    }));
}

const imageOrigins = new Set(["https://i.oneme.ru", "https://i.cdn.oneme.ru"]);

function validImage(type:string, bytes:Buffer) {
  if (bytes.length < 12) return false;
  if (type === "image/jpeg") return bytes.subarray(0,3).equals(Buffer.from([255,216,255]));
  if (type === "image/png") return bytes.subarray(0,8).equals(Buffer.from("89504e470d0a1a0a","hex"));
  return type === "image/webp" && bytes.toString("ascii",0,4)==="RIFF" &&
    bytes.toString("ascii",8,12)==="WEBP";
}

export async function getImages(page: Page, message: Message) {
  const images = [];
  for (const src of message.images ?? []) {
    const url = new URL(src);
    if (!imageOrigins.has(url.origin) || url.username || url.password)
      throw Error("Источник изображения не подтверждён.");
    const response = await page
      .context()
      .request.get(src, { timeout: 5000, maxRedirects: 0 });
    try {
      const type = response.headers()["content-type"]?.split(";")[0];
      const bytes = await response.body();
      if (
        !response.ok() ||
        !validImage(type,bytes)
      )
        throw Error("MAX не вернул изображение объявления.");
      images.push({ type, data: bytes.toString("base64") });
    } finally {
      await response.dispose();
    }
  }
  return images;
}
