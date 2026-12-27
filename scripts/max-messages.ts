import { stableValue } from "./max-ready.ts";
import type { BrowserContext, Page } from "playwright";
import { messageTime, type Message } from "./passenger.ts";

export const sourceTab = "max26-listings-source";
export const chatTab = (id: string) => "max26-listings-" + id.slice(1);

export async function emptyEditor(page: Page, name: string, path: string) {
  return page.evaluate(({name,path})=>{
    if (window.name!==name || location.pathname!==path) return false;
    if (document.querySelector('[aria-label="Delete attachment"],[role="dialog"],[aria-busy="true"]')) return false;
    const box = document.querySelector('main [role="textbox"]');
    if (!box) return path==="/" && !!document.querySelector("aside");
    return !box.textContent?.trim() && !box.querySelector("img,[data-lexical-emoji]");
  },{name,path});
}

export async function servicePage(context: BrowserContext, name: string, account?: string, preferred?: string) {
  let page: Page | undefined;
  for (const candidate of context.pages()) {
    if (!candidate.url().startsWith("https://web.max.ru/")) continue;
    if (await candidate.evaluate(() => window.name) !== name) continue;
    page ??= candidate;
    if (candidate.url() === preferred) {
      page = candidate;
      break;
    }
  }
  if (page) return page;
  page = await context.newPage();
  try {
    page.setDefaultTimeout(5000);
    await page.evaluate(value => { window.name = value; }, name);
    if (account) {
      await page.goto("https://web.max.ru/:settings/profile", {waitUntil:"domcontentloaded"});
      await page.getByText(account, {exact:true}).waitFor();
    }
    return page;
  } catch (error) {
    await page.close().catch(() => {});
    throw error;
  }
}

export async function openChat(
  context: BrowserContext,
  chat: { id: string; name: string },
  account?: string,
  allowEmpty = false,
  tabName = chatTab(chat.id),
) {
  const url = "https://web.max.ru" + chat.id;
  const page = await servicePage(context, tabName, account, url);
  if (page.url() !== url) {
    const path = new URL(page.url()).pathname;
    if (path !== "/:settings/profile" && path !== "/" && !await emptyEditor(page,tabName,path))
      throw Error("В служебной вкладке MAX есть черновик или открыто окно. Проверьте вкладку.");
    await page.goto(url, {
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
  if (!allowEmpty) await main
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
              images: Array.from(
                el.querySelectorAll<HTMLImageElement>("button.tile img"),
              ).map((img) => img.currentSrc || img.src),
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
    .filter((m) => m.match && (m.text || m.images.length))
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

export async function getImages(page: Page, message: Message) {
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

export function readDraft(page:Page) {
  const box = page.getByRole("main").getByRole("textbox");
  return box.evaluate((el) => {
    function read(node: Node): string {
      if (node.nodeType === 3) return node.textContent ?? "";
      if (node.nodeName === "BR") {
        return (node as HTMLElement).hasAttribute("data-lexical-managed-linebreak") ? "" : "\n";
      }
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
}

export async function prepareMessage(
  page: Page,
  message: Message,
  images: Awaited<ReturnType<typeof getImages>>,
  recipient: {id:string;name:string},
) {
  const main = page.getByRole("main");
  const box = main.getByRole("textbox");
  const send = main.getByRole("button", { name: "Send message", exact: true });
  const current = (await readDraft(page)).trim();
  const attachmentsPresent = await main
    .getByRole("button", { name: "Delete attachment" })
    .count();
  if (
    new URL(page.url()).pathname !== recipient.id ||
    !(await box.isEditable()) ||
    attachmentsPresent
  )
    throw Error("Проверьте адрес или вложение в переписке.");
  if (current && current === message.text && !images.length) return send;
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
  if (message.text) await box.evaluate((el, text) => {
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
  const draft = await readDraft(page);
  if (
    draft.trim() !== message.text ||
    new URL(page.url()).pathname !== recipient.id
  )
    throw Error("Текст черновика отличается от объявления.");
  if (await main.getByRole("button", { name: "Delete attachment" }).count() !== images.length)
    throw Error("Число вложений изменилось.");
  return send;
}

export function matchingMessage(messages:Message[], message:Message, oldKeys:Set<string>, sentAt?:number){
  const normalize=(text:string)=>text.replace(/\s+/gu,"");
  const matches=messages.filter(m=>
    !oldKeys.has(m.key) &&
    (sentAt===undefined || m.at!==undefined && m.at>=sentAt) &&
    normalize(m.text)===normalize(message.text) &&
    m.images?.length===(message.images?.length??0));
  return matches.length===1 ? matches[0].key : undefined;
}

export async function confirmMessage(page:Page, target:string, message:Message, oldKeys:Set<string>, channelSentAt?:number){
  return stableValue(async () => {
    if (new URL(page.url()).pathname !== target) throw Error("Открыта другая переписка.");
    const messages=await readMessages(page,channelSentAt===undefined?false:"channel",25);
    return matchingMessage(messages,message,oldKeys,channelSentAt);
  },120,7000);
}
