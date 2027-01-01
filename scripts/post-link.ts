import { postRef, validPostUrl } from "./max/post-ref.ts";
import { chromium, type Page } from "playwright";
import type { Entry, State } from "./scheduler/scheduler.ts";
import { journalFor } from "./scheduler/scheduler.ts";
import { db } from "./db/catalog.ts";
import { currentWorkspace } from "./db/workspace.ts";
import { readPublicationState } from "./db/state-store.ts";
import { waitForEarlierRows } from "./max/chat-history.ts";

export async function captureLink(page:Page,entry:Pick<Entry,"chatId"|"key">,channel=false){
  const ref=postRef(entry);
  if(!ref) return;
  const url=await copyPostLink(page,entry,channel);
  if(!url) return;
  await db.query("INSERT INTO max26_post_link(workspace,ref,url) VALUES($1,$2,$3) ON CONFLICT DO NOTHING",[currentWorkspace(),ref,url]);
  return url;
}

export async function copyPostLink(page:Page,entry:Pick<Entry,"chatId"|"key">,channel=false){
  if(new URL(page.url()).pathname!==entry.chatId || !/^-?\d+$/.test(entry.key)) return;
  const row=page.locator('main [data-window-chat-key="'+entry.key+'"]');
  const bubble=row.locator(channel?'[data-bubbles-variant]':'[data-bubbles-variant="outgoing"]');
  if(await bubble.count()!==1) return;
  await bubble.scrollIntoViewIfNeeded({timeout:2500});
  const copy=page.getByText(/^(Copy (?:message|post) link|Скопировать ссылку на (?:сообщение|пост|публикацию))$/i);
  // Capture only the link from the MAX menu, leaving the host clipboard untouched.
  await page.evaluate(()=>{
    const clipboard=navigator.clipboard;
    const previous=Object.getOwnPropertyDescriptor(clipboard,"writeText");
    const target=window as Window & {restoreCopy?:()=>string; waitForCopy?:()=>Promise<void>};
    let value="";
    let finish:()=>void;
    const copied = new Promise<void>(resolve=>{finish=resolve;});
    Object.defineProperty(clipboard,"writeText",{configurable:true,value:async(text:string)=>{
      value=text;
      finish();
    }});
    target.waitForCopy=async()=>{
      const timer=setTimeout(finish,2000);
      await copied;
      clearTimeout(timer);
    };
    target.restoreCopy=()=>{
      finish();
      if(previous) Object.defineProperty(clipboard,"writeText",previous);
      else Reflect.deleteProperty(clipboard,"writeText");
      delete target.waitForCopy;
      delete target.restoreCopy;
      return value;
    };
  });
  let url="";
  try{
    // A long caption can place the action button above the viewport when the bubble is centered.
    const bounds=await bubble.boundingBox({timeout:2500});
    if(!bounds) return;
    await bubble.click({button:"right",timeout:2500,position:{
      x:Math.min(85,bounds.width/2),y:Math.min(90,bounds.height/2)
    }});
    const actions=row.getByRole("button",{name:"Message actions",exact:true});
    await copy.or(actions).first().waitFor({timeout:2000});
    if(!await copy.isVisible()){
      await actions.click({timeout:2000});
      if(!await copy.isVisible()&&await actions.isVisible()) await actions.click({timeout:2000});
    }
    await copy.click({timeout:2500});
    await page.evaluate(()=>(window as Window & {waitForCopy?:()=>Promise<void>}).waitForCopy?.());
  }finally{
    url=await page.evaluate(()=>(window as Window & {restoreCopy?:()=>string}).restoreCopy?.()??"");
    // MAX closes the chat on Escape when the post menu has already disappeared.
    if(await copy.isVisible().catch(()=>false))
      await page.keyboard.press("Escape").catch(()=>{});
  }
  if(!validPostUrl(url,entry.chatId)) return;
  return url;
}

export async function lookup(ref:string){
  const state:State|undefined=await readPublicationState();
  if(!state) return;
  const entry=journalFor(state).find(item=>postRef(item)===ref);
  if(!entry) return;
  const saved=await db.query("SELECT url FROM max26_post_link WHERE workspace=$1 AND ref=$2",[currentWorkspace(),ref]);
  if(saved.rows[0]&&validPostUrl(saved.rows[0].url,entry.chatId)) return saved.rows[0].url;
  const browser=await chromium.connectOverCDP("http://127.0.0.1:9222");
  const page=await browser.contexts()[0].newPage();
  page.setDefaultTimeout(5000);
  try{
    await page.goto("https://web.max.ru"+entry.chatId,{waitUntil:"domcontentloaded",timeout:12000});
    const rows=page.locator("main [data-window-chat-key]");
    await rows.first().waitFor();
    for(let step=0;step<60;step++){
      if(new URL(page.url()).pathname!==entry.chatId) return;
      const keys=await rows.evaluateAll(items=>items.map(item=>item.getAttribute("data-window-chat-key")));
      if(keys.includes(entry.key)) return await captureLink(page,entry);
      const first=keys[0];
      if(!first||Number(first)>Number(entry.key)) return;
      await rows.first().hover();
      await page.mouse.wheel(0,-500);
      const moved=await waitForEarlierRows(page,first,1500,false);
      if(!moved) return;
    }
  }finally{
    await page.close().catch(()=>{});
    await browser.close();
  }
}

if(import.meta.main){
  try{
    const url=await lookup(process.argv[2]);
    if(url) console.log(url);
  }catch{
    process.exitCode=1;
  }finally{
    await db.end();
  }
}
