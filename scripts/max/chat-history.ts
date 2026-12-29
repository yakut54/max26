import type { Page } from "playwright";
import type { Check, Counter, Publication } from "../scheduler/scheduler.ts";
import { messageTime } from "../passenger/trip-time.ts";
import { LoadingTimeout, waitForDom } from "./dom-events.ts";

const href = "https://max.ru/channel_gruzidogruzipereezdKrai";
const selector = "main [data-window-chat-key]";

export async function waitForEarlierRows(page: Page, first: string, timeout: number, overlap: boolean) {
  const path = new URL(page.url()).pathname;
  try {
    await waitForDom(page.getByRole("main"), async () => {
      if (new URL(page.url()).pathname !== path) throw Error("Changed chat");
      const keys = await page.locator(selector).evaluateAll(rows =>
        rows.map(row => row.getAttribute("data-window-chat-key")));
      if (keys.length && (overlap ? keys.indexOf(first)>0 : keys[0]!==first)) return true;
    }, {timeout});
    return true;
  } catch (error) {
    if (error instanceof LoadingTimeout) return false;
    throw error;
  }
}

export async function history(page: Page) {
  const rows=await page.locator(selector).evaluateAll((elements,href)=>{
    const today=new Date();
    const day=new Date(today.getFullYear(),today.getMonth(),today.getDate()).valueOf();
    const panel=elements[0]?.parentElement?.parentElement?.parentElement;
    const labels=Array.from(panel?.querySelectorAll("span")??[]).filter(x=>!x.closest("[data-window-chat-key]")&&x.getClientRects().length&&x.textContent?.trim()==="Today");
    let dated=labels.length===1;
    return elements.map(e=>{
    if(Array.from(e.querySelectorAll("span")).some(x=>x.textContent?.trim()==="Today"&&!x.closest("[data-bubbles-variant]"))) dated=true;
    const clocks=Array.from(e.querySelectorAll('[data-message-double-click-ignore] span[role="button"]'))
      .map(x=>x.textContent?.trim()??"").filter(text=>/^\d{1,2}:\d{2}(?: (?:AM|PM))?$/.test(text));
    const clock=clocks.length===1?clocks[0]:"";
    return {
    clock,
    key:e.getAttribute("data-window-chat-key")!,
    index:Number(e.getAttribute("data-window-chat-index")),
    incoming:e.querySelector("[data-bubbles-variant]")?.getAttribute("data-bubbles-variant")==="incoming",
    outgoing:e.querySelector("[data-bubbles-variant]")?.getAttribute("data-bubbles-variant")==="outgoing",
    advertisement:!!e.querySelector('a[href="'+href+'"]') || !!e.textContent?.includes("Рекламный баннер БЕСПЛАТНО"),
    media:!!e.querySelector('button.tile, img:not([alt="😉"])'),
    bold:Array.from(e.querySelectorAll("b,strong")).filter(node=>node.textContent?.trim()).length,
    minute:dated?(()=>{
      const stamp=clock.match(/^(\d{1,2}):(\d{2}) (AM|PM)$/);
      if(!stamp) return undefined;
      const [,h,m,period]=stamp;
      const hour=Number(h);
      if(hour<1||hour>12||Number(m)>59) return undefined;
      const value=day+((hour%12+(period==="PM"?12:0))*60+Number(m))*60000;
      return value<=today.valueOf()?value:undefined;
    })():undefined
  }})},href);
  const now=Date.now();
  return rows.map(({clock,...row})=>({
    ...row,
    minute:messageTime(row.key,clock,now)??row.minute
  }));
}

type Rows = Awaited<ReturnType<typeof history>>;
export function reachedThreshold(rows:Rows,prior:Publication,confirmedAt?:number|null) {
  if(!confirmedAt || !Number.isFinite(confirmedAt)) return false;
  let count=0;
  let newer=Infinity;
  for(let i=rows.length-1;i>=0;i--){
    const row=rows[i];
    if(row.outgoing&&row.advertisement) return false;
    if(!row.incoming||row.advertisement) continue;
    if(row.minute===undefined||row.minute<=confirmedAt||row.minute>newer) return false;
    newer=row.minute;
    if(++count>=prior.threshold) return true;
  }
  return false;
}
export function continuous(rows:Rows) {
  return rows.length>0 && new Set(rows.map(r=>r.key)).size===rows.length &&
    rows.every((r,i)=>r.key && Number.isInteger(r.index) && (!i || r.index===rows[i-1].index+1));
}

export function changedHistory(initial:Rows, latest:Rows) {
  if (!continuous(latest)) return "incomplete";
  if (latest.at(-1)?.key !== initial.at(-1)?.key) return "feed_changed";
}

export function prepend(older:Rows, current:Rows): Rows|undefined {
  if(!continuous(older)) return;
  const overlap=older.findIndex(r=>r.key===current[0].key);
  if(overlap<=0 || older.slice(overlap).some((r,i)=>r.key!==current[i]?.key)) return;
  const combined=[...older.slice(0,overlap),...current];
  if(new Set(combined.map(r=>r.key)).size!==combined.length) return;
  return combined;
}

export function accumulate(rows:Rows, prior:Publication, observedAt:number, confirmedAt?:number|null,
  previousCheck?:Check, gap?:Counter["gap"]):Counter|undefined {
  const previous=prior.counter;
  const latest=rows.findLast(r=>r.outgoing&&r.advertisement);
  if(latest && latest.key!==prior.key) return;
  const start=rows.findIndex(r=>r.key===prior.key);
  const anchor=previous ? rows.findIndex(r=>r.key===previous.anchor) : -1;
  const eligible=(r:Rows[number])=>r.incoming&&!r.advertisement;
  const after=(time:number|undefined|null)=>{
    if(!time || !Number.isFinite(time)) return [];
    const keys:string[]=[];
    let newer=Infinity;
    for(let i=rows.length-1;i>=0;i--){
      const row=rows[i];
      if(!eligible(row)) continue;
      if(row.minute===undefined||row.minute<=time||row.minute>newer) break;
      newer=row.minute;
      keys.push(row.key);
    }
    return keys;
  };
  const baseline=previous?.baseline??(previousCheck?.reason==="threshold"?previousCheck.count??0:0);
  const keys=new Set(previous?.keys);
  const known=baseline+keys.size;
  const full=start>=0 ? rows.slice(start+1).filter(eligible).map(r=>r.key) : after(confirmedAt);
  const since=previous?.observedAt??(baseline?previousCheck?.at:undefined);
  const extra=anchor>=0 ? rows.slice(anchor+1).filter(eligible).map(r=>r.key) : after(since);
  for(const key of extra) keys.add(key);
  const proven=baseline+keys.size;
  const useFull=full.length>=proven && (start>=0||full.length>known);
  const counter:Counter={
    anchor:rows.at(-1)!.key,observedAt,
    baseline:useFull?0:baseline,
    keys:(useFull?full:[...keys]).slice(0,prior.threshold),
    gap:start>=0?undefined:anchor>=0?previous?.gap:gap
  };
  if(counter.baseline+counter.keys.length>=prior.threshold) counter.gap=undefined;
  return counter;
}

export function firstPublicationCount(rows:Rows) {
  return rows.filter(row=>row.incoming&&!row.outgoing).length;
}

export async function scanHistory(page:Page, initial:Rows, check:()=>Promise<void>, enough:(rows:Rows)=>boolean,stopAtAdvertisement=true) {
  const bottom=page.getByRole("main").getByRole("button",{name:/Scroll to.*end/i});
  const rows=page.locator(selector);
  const path=new URL(page.url()).pathname;
  let current=initial;
  let stalled=0;
  const finish=(gap?:Counter["gap"])=>({rows:current,gap});
  try {
    for(let step=0;step<=80;step++){
      await check();
      if(new URL(page.url()).pathname!==path) throw Error("Changed chat");
      if(stopAtAdvertisement&&current.some(r=>r.outgoing&&r.advertisement)||enough(current)) return finish();
      if(step===80) return finish("limit");
      const first=current[0].key;
      // Align the oldest loaded row once, keeping it as the overlap with the next window.
      const aligned=await rows.first().evaluate((row,key)=>{
        if(row.getAttribute("data-window-chat-key")!==key) return false;
        row.scrollIntoView({block:"start",inline:"nearest",behavior:"instant"});
        return true;
      },first);
      if(!aligned) return finish("overlap");
      const changed=await waitForEarlierRows(page,first,2500,true);
      if(!changed) {
        if(++stalled>=3 || await rows.first().getAttribute("data-window-chat-key")!==first) return finish("missing");
        continue;
      }
      stalled=0;
      const merged=prepend(await history(page),current);
      if(!merged) return finish("overlap");
      current=merged;
    }
  } finally {
    if(new URL(page.url()).pathname===path && await bottom.isVisible()){
      await bottom.click();
      await bottom.waitFor({state:"hidden"});
    }
  }
  return finish("limit");
}

export async function countSincePublication(page:Page, initial:Rows, prior:Publication, check:()=>Promise<void>, confirmedAt?:number|null,previousCheck?:Check) {
  const observedAt=Date.now();
  const {rows,gap}=await scanHistory(page,initial,check,current=>
    current.some(r=>r.key===prior.counter?.anchor)||reachedThreshold(current,prior,confirmedAt));
  return accumulate(rows,prior,observedAt,confirmedAt,previousCheck,gap);
}
