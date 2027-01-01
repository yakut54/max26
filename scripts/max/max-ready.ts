import type { Locator, Page } from "playwright";
import { LoadingTimeout, waitForDom } from "./dom-events.ts";

export { LoadingTimeout };

export class SourceUnavailable extends Error {}

export async function waitForContent(root:Locator,mode:"chat"|"profile"|"pin"|"source"|"listing",expectedPin=false,previousPin?:string){
  const result = await waitForDom(root,()=>root.evaluate((element,{mode,expectedPin,previousPin})=>{
    const visible=(node:Element)=>node.getClientRects().length>0;
    const loading=element.querySelectorAll('[aria-busy="true"],[role="progressbar"],.spinner,.skeleton,.loader');
    if(element.matches('[aria-busy="true"]') || Array.from(loading).some(node=>{
      const rect=node.getBoundingClientRect();
      return visible(node)&&rect.bottom>0&&rect.top<innerHeight&&rect.right>0&&rect.left<innerWidth;
    })) return;
    if(mode==="profile") {
      const text=element.textContent?.trim();
      return text?{text}:undefined;
    }
    if(mode==="pin") {
      const preview=element.querySelector(".preview")?.textContent?.trim();
      return preview && preview!==previousPin ? {text:preview}:undefined;
    }
    const rows=element.querySelectorAll("[data-window-chat-key]");
    const editor=element.querySelector('[role="textbox"]');
    const pin=element.querySelector(".pinbar");
    if(mode==="listing" && !rows.length && !editor &&
      Array.from(element.querySelectorAll("button")).some(button=>visible(button) &&
        /^(Leave and report|Выйти и пожаловаться)$/iu.test(button.innerText.trim() || button.getAttribute("aria-label") || "")))
      return {unavailable:true};
    if(mode==="listing" && !element.querySelector("[data-window-chat-key] [data-bubbles-variant]")) return;
    if(!rows.length || mode!=="source" && mode!=="listing" && (!editor||!visible(editor)) || expectedPin&&!pin) return;
    return {
      path:location.pathname,
      first:rows[0].getAttribute("data-window-chat-key"),
      last:rows[rows.length-1].getAttribute("data-window-chat-key"),
      count:rows.length,
      editor:editor?.textContent,
      pin:expectedPin?pin?.textContent:undefined,
      attachments:element.querySelectorAll('[aria-label="Delete attachment"]').length
    };
  },{mode,expectedPin,previousPin}),{quiet:mode==="pin"?350:800,timeout:10000});
  if("unavailable" in result) throw new SourceUnavailable("MAX показывает «Выйти и пожаловаться». История и поле ввода недоступны");
  return result;
}

export async function waitForChat(page:Page,id:string,expectedPin=false){
  await page.waitForURL(url=>url.pathname===id,{timeout:8000});
  await waitForContent(page.getByRole("main"),"chat",expectedPin);
  if(new URL(page.url()).pathname!==id) throw new LoadingTimeout("Chat changed during loading");
}
