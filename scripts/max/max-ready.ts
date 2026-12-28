import { setTimeout as sleep } from "node:timers/promises";
import type { Locator, Page } from "playwright";

export class LoadingTimeout extends Error {}

export async function stableValue<T>(read:()=>Promise<T|undefined>,quietMs=800,timeoutMs=10000){
  const deadline=performance.now()+timeoutMs;
  let previous:string|undefined;
  let since=0;
  while(performance.now()<deadline){
    const value=await read();
    const now=performance.now();
    const key=JSON.stringify(value);
    if(key!==previous){
      since=now;
      previous=key;
    }
    if(value!==undefined&&now-since>=quietMs&&now<deadline) return value;
    await sleep(120);
  }
  throw new LoadingTimeout("MAX did not finish loading");
}

export async function waitForContent(root:Locator,mode:"chat"|"profile"|"pin"|"source",expectedPin=false){
  return stableValue(()=>root.evaluate((element,{mode,expectedPin})=>{
    const visible=(node:Element)=>node.getClientRects().length>0;
    const loading=element.querySelectorAll('[aria-busy="true"],[role="progressbar"],.spinner,.skeleton,.loader');
    if(Array.from(loading).some(node=>{
      const rect=node.getBoundingClientRect();
      return visible(node)&&rect.bottom>0&&rect.top<innerHeight&&rect.right>0&&rect.left<innerWidth;
    })) return;
    if(mode==="profile") return {text:element.textContent?.trim()};
    if(mode==="pin") {
      const preview=element.querySelector(".preview")?.textContent?.trim();
      return preview?{text:preview}:undefined;
    }
    const rows=element.querySelectorAll("[data-window-chat-key]");
    const editor=element.querySelector('[role="textbox"]');
    const pin=element.querySelector(".pinbar");
    if(!rows.length || mode!=="source" && (!editor||!visible(editor)) || expectedPin&&!pin) return;
    return {
      path:location.pathname,
      first:rows[0].getAttribute("data-window-chat-key"),
      last:rows[rows.length-1].getAttribute("data-window-chat-key"),
      count:rows.length,
      editor:editor?.textContent,
      pin:expectedPin?pin?.textContent:undefined,
      attachments:element.querySelectorAll('[aria-label="Delete attachment"]').length
    };
  },{mode,expectedPin}),mode==="pin"?350:800);
}

export async function waitForChat(page:Page,id:string,expectedPin=false){
  await page.waitForURL(url=>url.pathname===id,{timeout:8000});
  await waitForContent(page.getByRole("main"),"chat",expectedPin);
  if(new URL(page.url()).pathname!==id) throw new LoadingTimeout("Chat changed during loading");
}
