import type { BrowserContext, Page } from "playwright";
import { chatTab } from "../max/max-tabs.ts";
import { changedDraft, editorText, readDraft } from "../max/max-editor.ts";
import { waitForDom } from "../max/dom-events.ts";
import { changedLinks, readLinks, sameLinks } from "../max/message-links.ts";
import type { Preparation } from "./preparation.ts";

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

export function matchingDraft(expected: Preparation, text: string, links: Preparation["links"], photos: string[]) {
  if (!text && !photos.length) return false;
  if (text && editorText(text) !== editorText(expected.text)) return false;
  if (!sameLinks(text ? expected.links : [],links)) return false;
  return photos.every((hash,index) => hash === expected.photos[index]);
}

export async function discardOwnDraft(page:Page, targetId:string, expected:Preparation) {
  if (await channelPage(page.context(),targetId)!==page) return false;
  const main=page.getByRole("main");
  const box=main.getByRole("textbox");
  const attachments=main.getByRole("button",{name:"Delete attachment",exact:true});
  const draft=await readDraft(page);
  const readState = async () => {
    if (await channelPage(page.context(),targetId)!==page || await readDraft(page)!==draft) return;
    if (await main.locator('[aria-busy="true"],[role="progressbar"]').count()) return;
    const links=await box.locator("a[href]").evaluateAll(readLinks);
    const hashes=await attachments.evaluateAll(async buttons => {
      const result: string[] = [];
      for(const button of buttons){
        const img=button.parentElement?.querySelector("img");
        if(!img || !img.src.startsWith("blob:")) return;
        const src=img.src;
        await img.decode();
        const bytes=await (await fetch(src)).arrayBuffer();
        const digest=await crypto.subtle.digest("SHA-256",bytes);
        if(!img.isConnected || img.src!==src) return;
        result.push(Array.from(new Uint8Array(digest),byte=>byte.toString(16).padStart(2,"0")).join(""));
      }
      return result;
    });
    if(!hashes || !matchingDraft(expected,draft,links,hashes)) return;
    if(await readDraft(page)===draft && await attachments.count()===hashes.length) return hashes.length;
  };
  const count=await waitForDom(main,readState,{quiet:300,timeout:3000});
  for(let i=count-1;i>=0;i--){
    if(await readState()!==i+1) return false;
    await attachments.nth(i).click({timeout:1000});
    await waitForDom(main,async()=>await attachments.count()===i ? true : undefined,{timeout:2000});
  }
  if(draft){
    if(await readState()!==0) return false;
    await box.press("ControlOrMeta+a");
    if(await readState()!==0) return false;
    await box.press("Backspace");
  }
  return waitForClearEditor(page.context(),targetId,2500);
}
