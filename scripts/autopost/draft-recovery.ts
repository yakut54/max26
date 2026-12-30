import type { BrowserContext, Page } from "playwright";
import { chatTab } from "../max/max-tabs.ts";
import { changedDraft, readDraft } from "../max/max-editor.ts";
import { waitForDom } from "../max/dom-events.ts";
import { changedLinks, readLinks, sameLinks } from "../max/message-links.ts";
import type { Material } from "./autopost-max.ts";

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

// Only undo a paste made in the empty service editor during this attempt.
export async function discardOwnDraft(page:Page, targetId:string, post:Material) {
  if (await channelPage(page.context(),targetId)!==page) return false;
  const main=page.getByRole("main");
  const box=main.getByRole("textbox");
  const attachments=main.getByRole("button",{name:"Delete attachment",exact:true});
  const draft=await readDraft(page);
  const content=(text:string)=>text.replace(/\s+/gu,"");
  if(!draft && !post.images.length) return false;
  if(draft && content(draft)!==content(post.message.text)) return false;
  if(await attachments.count()!==post.images.length) return false;
  const links=await box.locator("a[href]").evaluateAll(readLinks);
  if(draft && !sameLinks(post.message.links??[],links)) return false;
  const matches=await attachments.evaluateAll(async (buttons,images)=>{
    for(const [i,button] of buttons.entries()){
      const img=button.parentElement?.querySelector("img");
      if(!img || !img.src.startsWith("blob:")) return false;
      await img.decode();
      const blob=await (await fetch(img.src)).blob();
      const data=await new Promise<string>((resolve,reject)=>{
        const reader=new FileReader();
        reader.onload=()=>resolve(String(reader.result).split(",")[1]);
        reader.onerror=()=>reject(reader.error);
        reader.readAsDataURL(blob);
      });
      if(data!==images[i].data || !img.isConnected) return false;
    }
    return true;
  },post.images);
  if(!matches || await channelPage(page.context(),targetId)!==page || await readDraft(page)!==draft) return false;
  for(let i=post.images.length-1;i>=0;i--){
    if(await attachments.count()!==i+1 || await readDraft(page)!==draft) return false;
    await attachments.nth(i).click({timeout:1000});
  }
  if(draft && await readDraft(page)===draft && await attachments.count()===0){
    await box.press("ControlOrMeta+a");
    if(await readDraft(page)!==draft) return false;
    await box.press("Backspace");
  }
  return await waitForClearEditor(page.context(),targetId,2500);
}
