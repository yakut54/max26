import type { BrowserContext } from "playwright";
import { chatTab } from "../max/max-tabs.ts";
import { changedDraft, readDraft } from "../max/max-editor.ts";
import { waitForDom } from "../max/dom-events.ts";
import { changedLinks } from "../max/message-links.ts";

export const attachmentDraft = "В канале есть черновик с вложением. Проверьте его в MAX.";
export const textDraft = "В канале есть текстовый черновик. Проверьте его в MAX.";
export const unmatchedDraft = "Текстовый черновик в канале не совпадает с доступными объявлениями. Проверьте его в MAX.";

export function isDraftError(error?: string) {
  return error === attachmentDraft || error === textDraft || error === unmatchedDraft ||
    error === changedDraft || error === changedLinks;
}

// A manual send can clear the editor between scheduled attempts. Never open or navigate a tab here.
async function channelPage(context: BrowserContext, targetId: string) {
  const url = "https://web.max.ru" + targetId;
  for (const page of context.pages()) {
    if (page.url() !== url || page.isClosed()) continue;
    if (await page.evaluate(() => window.name) === chatTab(targetId)) return page;
  }
}

export async function editorIsClear(context: BrowserContext, targetId: string) {
  const page = await channelPage(context,targetId);
  if (!page) return false;
  const main = page.getByRole("main");
  const box = main.getByRole("textbox");
  if (await box.count() !== 1 || !await box.isVisible() || !await box.isEditable({timeout: 500})) return false;
  if (await page.locator('main[aria-busy="true"],main :is([aria-label="Delete attachment"],[aria-busy="true"],[role="progressbar"])').count()) return false;
  if ((await readDraft(page)).trim()) return false;
  return page.url() === "https://web.max.ru" + targetId;
}

export async function waitForClearEditor(context: BrowserContext, targetId: string, timeout: number) {
  const page = await channelPage(context,targetId);
  if (!page) return false;
  return waitForDom(page.getByRole("main"),async()=>{
    if (await editorIsClear(context,targetId)) return true;
  },{quiet:250,timeout});
}
