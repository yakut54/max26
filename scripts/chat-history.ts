import type { Page } from "playwright";
import { countAfter, type Publication } from "./scheduler.ts";

const href = "https://max.ru/channel_gruzidogruzipereezdKrai";
const selector = "main [data-window-chat-key]";

export async function history(page: Page) {
  return page.locator(selector).evaluateAll((elements,href)=>elements.map(e=>({
    key:e.getAttribute("data-window-chat-key")!,
    index:Number(e.getAttribute("data-window-chat-index")),
    incoming:e.querySelector("[data-bubbles-variant]")?.getAttribute("data-bubbles-variant")==="incoming",
    outgoing:e.querySelector("[data-bubbles-variant]")?.getAttribute("data-bubbles-variant")==="outgoing",
    advertisement:!!e.querySelector('a[href="'+href+'"]') || !!e.textContent?.includes("Рекламный баннер БЕСПЛАТНО"),
    media:!!e.querySelector('img:not([alt="😉"])'),
    bold:e.querySelectorAll("b").length
  })),href);
}

type Rows = Awaited<ReturnType<typeof history>>;
export function continuous(rows:Rows) {
  return rows.length>0 && new Set(rows.map(r=>r.key)).size===rows.length &&
    rows.every((r,i)=>r.key && Number.isInteger(r.index) && (!i || r.index===rows[i-1].index+1));
}

export function prepend(older:Rows, current:Rows): Rows|undefined {
  if(!continuous(older)) return;
  const overlap=older.findIndex(r=>r.key===current[0].key);
  if(overlap<=0 || older.slice(overlap).some((r,i)=>r.key!==current[i]?.key)) return;
  const combined=[...older.slice(0,overlap),...current];
  if(new Set(combined.map(r=>r.key)).size!==combined.length) return;
  return combined;
}

export async function countSincePublication(page:Page, initial:Rows, prior:Publication, check:()=>Promise<void>) {
  const bottom=page.getByRole("main").getByRole("button",{name:/Scroll to.*end/i});
  const rows=page.locator(selector);
  const path=new URL(page.url()).pathname;
  let current=initial;
  let stalled=0;
  try {
    for(let step=0;step<=80;step++){
      await check();
      if(new URL(page.url()).pathname!==path) throw Error("Changed chat");
      const last=current.findLast(r=>r.outgoing&&r.advertisement);
      if(last) return last.key===prior.key ? countAfter(current,prior.key) : undefined;
      if(step===80) return;
      const first=current[0].key;
      await rows.first().hover();
      await page.mouse.wheel(0,-450);
      const changed=await page.waitForFunction(({selector,first})=>{
        const keys=Array.from(document.querySelectorAll(selector),e=>e.getAttribute("data-window-chat-key"));
        return keys.indexOf(first)>0;
      },
        {selector,first},{timeout:2500}).then(()=>true,()=>false);
      if(!changed) {
        if(++stalled>=3 || await rows.first().getAttribute("data-window-chat-key")!==first) return;
        continue;
      }
      stalled=0;
      const merged=prepend(await history(page),current);
      if(!merged) return;
      current=merged;
    }
  } finally {
    if(new URL(page.url()).pathname===path && await bottom.isVisible()){
      await bottom.click();
      await bottom.waitFor({state:"hidden"});
    }
  }
}
