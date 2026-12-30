import { LoadingTimeout, waitForDom } from "./dom-events.ts";
import type { Page } from "playwright";
import { type Message } from "../passenger/passenger.ts";
import { readMessages, getImages, normalizeLineBreaks } from "./max-messages.ts";
import { changedLinks, linkedHtml, readLinks, sameLinks } from "./message-links.ts";

export const changedDraft = "Текст черновика отличается от объявления.";

// MAX strips trailing spaces at line breaks when it pastes formatted text.
export function editorText(text:string) {
  return normalizeLineBreaks(text).replace(/[\u00a0\u202f]/gu," ").replace(/[ \t]+\n/g, "\n");
}

export async function readDraft(page:Page) {
  const box = page.getByRole("main").getByRole("textbox");
  const draft = await box.evaluate((el) => {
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
  return normalizeLineBreaks(draft);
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
  const expected = normalizeLineBreaks(message.text);
  const html = message.links?.length ? linkedHtml(expected, message.links) : undefined;
  const current = editorText((await readDraft(page)).trim());
  const comparable = editorText(expected);
  const attachmentsPresent = await main
    .getByRole("button", { name: "Delete attachment" })
    .count();
  if (
    new URL(page.url()).pathname !== recipient.id ||
    !(await box.isEditable()) ||
    attachmentsPresent
  )
    throw Error("Проверьте адрес или вложение в переписке.");
  if (current && (current !== comparable || images.length))
    throw Error("Проверьте адрес или черновик в переписке.");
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
    await waitForDom(main, async () => {
      const count = await attachments.count();
      if (count > images.length) throw Error("Число вложений изменилось.");
      if (count === images.length) return true;
    }, { timeout: 4000 });
  }
  if (!current && expected) await box.evaluate((el, { text, html }) => {
    const transfer = new DataTransfer();
    if (html) transfer.setData("text/html", html);
    transfer.setData("text/plain", text);
    el.dispatchEvent(
      new ClipboardEvent("paste", {
        clipboardData: transfer,
        bubbles: true,
        cancelable: true,
      }),
    );
  }, { text: expected, html });
  const attachments = main.getByRole("button", { name: "Delete attachment" });
  let draft = "";
  let count = 0;
  let linksMatch = true;
  try {
    await waitForDom(main, async () => {
      if (new URL(page.url()).pathname !== recipient.id) throw Error("Открыта другая переписка.");
      if (await page.locator('main[aria-busy="true"], main :is([aria-busy="true"],[role="progressbar"])').count()) return;
      draft = editorText((await readDraft(page)).trim());
      count = await attachments.count();
      if (draft !== comparable || count !== images.length) return;
      if (message.links?.length) {
        linksMatch = sameLinks(message.links, await box.locator("a[href]").evaluateAll(readLinks));
        if (!linksMatch) return;
      }
      if (await send.isVisible() && await send.isEnabled() && await box.isEditable()) return true;
    }, { quiet: 250, timeout: 4000 });
  } catch (error) {
    if (!(error instanceof LoadingTimeout)) throw error;
    if (draft !== comparable) throw Error(changedDraft);
    if (count !== images.length) throw Error("Число вложений изменилось.");
    if (!linksMatch) throw Error(changedLinks);
    throw error;
  }
  return send;
}

export function matchingMessage(messages:Message[], message:Message, oldKeys:Set<string>, sentAt?:number){
  const normalize=(text:string)=>editorText(text).trim();
  const matches=messages.filter(m=>
    !oldKeys.has(m.key) &&
    (sentAt===undefined || m.at!==undefined && m.at>=sentAt) &&
    normalize(m.text)===normalize(message.text) &&
    (!message.links?.length || sameLinks(message.links, m.links ?? [])) &&
    m.images?.length===(message.images?.length??0) &&
    (m.photoCount??m.images?.length)===(message.images?.length??0));
  return matches.length===1 ? matches[0].key : undefined;
}

export async function confirmMessage(page:Page, target:string, message:Message, oldKeys:Set<string>, channelSentAt?:number){
  return waitForDom(page.getByRole("main"), async () => {
    if (new URL(page.url()).pathname !== target) throw Error("Открыта другая переписка.");
    const messages=await readMessages(page,channelSentAt===undefined?false:"channel",25);
    return matchingMessage(messages,message,oldKeys,channelSentAt);
  },{quiet:120,timeout:7000});
}
