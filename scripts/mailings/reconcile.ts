import type { BrowserContext, Page } from "playwright";
import { randomInt } from "node:crypto";
import { readFile, rename, writeFile, unlink } from "node:fs/promises";
import { catalog, material } from "../db/catalog.ts";
import { statePath } from "../history.ts";
import { confirmMailing, queue } from "../scheduler/dual.ts";
import type { Rules, State } from "../scheduler/scheduler.ts";
import { waitForDom } from "../max/dom-events.ts";
import { history } from "../max/chat-history.ts";
import { readMessages, normalizeLineBreaks } from "../max/max-messages.ts";
import { waitForMedia } from "../max/message-media.ts";
import { logEvent } from "../events/event-store.ts";
import { check } from "./publication-guard.ts";
import { waitForChat } from "../max/max-ready.ts";
import { spawn } from "node:child_process";
import { connect } from "node:net";

export async function reconcileMailing(context: BrowserContext, state: State, rules: Rules, chatId=state.pending) {
  const dual=state.dual;
  const review=chatId ? state.reviews?.[chatId] : undefined;
  const campaign=review?.campaign??dual?.pending;
  if(!chatId || !dual || !campaign || !state.journal) return false;
  const q=queue(dual,campaign);
  const started=review??q.checks[chatId];
  const config=await catalog();
  const item=config?.campaigns.find(c=>c.id===campaign);
  const chat=config?.chats.find(c=>c.id===chatId);
  if(!item || !chat || !started || (!review && q.checks[chatId]?.reason!=="ready")) return false;
  const post=await material(review?.version??dual.versions[campaign]);
  const pages=context.pages().filter(page=>page.url()==="https://web.max.ru"+chatId);
  if(pages.length!==1) return false;
  const page=pages[0];
  const main=page.getByRole("main");
  const row=await waitForDom(main,async()=>{
      await check(page);
      if(new URL(page.url()).pathname!==chatId || await main.getByRole("button",{name:"Delete attachment"}).count()) return;
      const matches=(await history(page)).filter(r=>r.outgoing && r.media && r.bold===post.bold &&
        (/^-\d{13}$/.test(r.key) || /^\d{18}$/.test(r.key)));
      const candidates=matches.filter(r=>{
        const at=r.key.startsWith("-") ? -Number(r.key) : Number(BigInt(r.key)>>16n);
        return at>=started.at && at<=started.at+120000;
      });
      if(candidates.length!==1) return;
      const [message]=await readMessages(page,false,1,candidates[0].key);
      if(!message || message.text!==normalizeLineBreaks(post.text).trim() || message.images?.length!==1) return;
      const urls=post.text.match(/https?:\/\/[^\s<>]+/gu)??[];
      if(urls.some(url=>!message.links?.some(link=>link.href===new URL(url).href))) return;
      return message;
  },{quiet:250,timeout:7000});
  const media=await waitForMedia(page,row.key,250);
  if(media.state!=="ready" || media.images.length!==1 || new URL(page.url()).pathname!==chatId || !row.at) return false;
  confirmMailing(state,chatId,campaign,row.key,row.at,{
      ...rules,sendIntervalSeconds:{min:item.min*60,max:item.max*60},
  },randomInt);
  if(!review && q.targets?.[q.cursor]===chatId) {
    q.cursor++;
    if(q.cursor===q.targets.length){q.cursor=0;q.pass++;}
  }
  await writeFile(statePath+".tmp",JSON.stringify(state),{mode:0o600,flush:true});
  await rename(statePath+".tmp",statePath);
  await logEvent({scope:"mailing",level:"info",stage:"Сверка",campaign,chatId,chatName:chat.name,
      message:"Публикация подтверждена по истории MAX",detail:"Повторная отправка не требуется"});
  return true;
}

const requestPath=(chatId:string)=>"/tmp/max26-review-"+chatId.slice(2);

export async function requestReview(chatId:string) {
  if(!/^\/-\d+$/.test(chatId)) throw Error("Проверьте чат.");
  const state:State=JSON.parse(await readFile(statePath,"utf8"));
  const review=state.reviews?.[chatId];
  if(review){
    await writeFile(requestPath(chatId),String(review.at),{mode:0o600});
    return;
  }
  if(state.pending!==chatId || state.run?.status!=="stopped") throw Error("Сверка уже завершена.");
  const online=await new Promise<boolean>(resolve=>{
    const socket=connect("\0max26-worker-Y");
    socket.once("connect",()=>{socket.destroy();resolve(true);});
    socket.once("error",()=>resolve(false));
  });
  if(online) throw Error("Планировщик уже выполняет сверку.");
  const worker=spawn(process.execPath,["scripts/worker.ts","--resume"],{detached:true,stdio:"ignore"});
  worker.unref();
}

export async function reviewRequested(page:Page,state:State,rules:Rules,chatId:string) {
  const path=requestPath(chatId);
  const stamp=await readFile(path,"utf8").catch((error:NodeJS.ErrnoException)=>{
    if(error.code==="ENOENT") return;
    throw error;
  });
  if(!stamp) return;
  await unlink(path);
  if(stamp!==String(state.reviews?.[chatId]?.at)) return;
  const context={scope:"mailing" as const,stage:"Сверка",chatId,campaign:state.reviews?.[chatId]?.campaign};
  try{
    await check(page);
    if(new URL(page.url()).pathname!==chatId)
      await page.goto("https://web.max.ru"+chatId,{waitUntil:"domcontentloaded"});
    await waitForChat(page,chatId);
    if(await reconcileMailing(page.context(),state,rules,chatId)) return;
  }catch(error){
    await logEvent({...context,level:"warning",message:"Сверка не завершена",detail:"Проверьте публикацию в MAX."});
    return;
  }
  await logEvent({...context,level:"warning",message:"Публикация не подтверждена",detail:"Чат остаётся на сверке."});
}
