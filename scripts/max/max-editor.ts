import { stableValue } from "./max-ready.ts";
import type { Page } from "playwright";
import { type Message } from "../passenger/passenger.ts";
import { readMessages, getImages } from "./max-messages.ts";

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
