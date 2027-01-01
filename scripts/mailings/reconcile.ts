import type { BrowserContext, Page } from "playwright";
import { randomInt } from "node:crypto";
import { readFile, writeFile, unlink } from "node:fs/promises";
import { catalog, material } from "../db/catalog.ts";
import { readPublicationState, savePublicationState } from "../db/state-store.ts";
import { socketName } from "../db/workspace.ts";
import { currentReview, resolveReview, validateReview, type ReviewRequest } from "../scheduler/mailing-review.ts";
import type { Rules, State } from "../scheduler/scheduler.ts";
import { waitForDom } from "../max/dom-events.ts";
import { history } from "../max/chat-history.ts";
import { readMessages } from "../max/max-messages.ts";
import { editorText } from "../max/max-editor.ts";
import { waitForMedia } from "../max/message-media.ts";
import { logEvent } from "../events/event-store.ts";
import { check } from "./publication-guard.ts";
import { waitForChat } from "../max/max-ready.ts";
import { spawn } from "node:child_process";
import { connect } from "node:net";

export async function reconcileMailing(context: BrowserContext, state: State, rules: Rules, chatId=state.pending,
  request?:ReviewRequest) {
  if(!chatId || !state.journal) return false;
  const started=currentReview(state,chatId);
  if(!started) return false;
  const {campaign,at}=started;
  const command=request??{chatId,campaign,at,choice:"check"};
  validateReview(state,command);
  const config=await catalog();
  const item=config?.campaigns.find(c=>c.id===campaign);
  const chat=config?.chats.find(c=>c.id===chatId);
  if(!item || !chat) return false;
  const receipt=command.choice==="check" ? await findReceipt(context,chatId,started.version,at) : undefined;
  if(command.choice==="check" && !receipt) return false;
  resolveReview(state,command,{
    ...rules,sendIntervalSeconds:{min:item.min*60,max:item.max*60},
  },Date.now(),randomInt,receipt);
  await savePublicationState(state);
  const message=command.choice==="absent" ? "Пользователь подтвердил отсутствие поста" :
    command.choice==="published" ? "Пользователь подтвердил публикацию" : "Публикация подтверждена по истории MAX";
  await logEvent({scope:"mailing",level:"info",stage:"Сверка",campaign,chatId,chatName:chat.name,message,
    detail:command.choice==="absent"?"Чат возвращён в очередь":"Повторная отправка не требуется"});
  return true;
}

async function findReceipt(context:BrowserContext,chatId:string,version:string,startedAt:number) {
  const post=await material(version);
  const pages=context.pages().filter(page=>page.url()==="https://web.max.ru"+chatId);
  if(pages.length!==1) return;
  const page=pages[0];
  const main=page.getByRole("main");
  const row=await waitForDom(main,async()=>{
      await check(page);
      if(new URL(page.url()).pathname!==chatId || await main.getByRole("button",{name:"Delete attachment"}).count()) return;
      const matches=(await history(page)).filter(r=>r.outgoing && r.media && r.bold===post.bold &&
        (/^-\d{13}$/.test(r.key) || /^\d{18}$/.test(r.key)));
      const candidates=matches.filter(r=>{
        const at=r.key.startsWith("-") ? -Number(r.key) : Number(BigInt(r.key)>>16n);
        return at>=startedAt && at<=startedAt+120000;
      });
      if(candidates.length!==1) return;
      const [message]=await readMessages(page,false,1,candidates[0].key);
      if(!message || editorText(message.text)!==editorText(post.text).trim() || message.images?.length!==1) return;
      const urls=post.text.match(/https?:\/\/[^\s<>]+/gu)??[];
      if(urls.some(url=>!message.links?.some(link=>link.href===new URL(url).href))) return;
      return message;
  },{quiet:250,timeout:7000});
  const media=await waitForMedia(page,row.key,250);
  if(media.state!=="ready" || media.images.length!==1 || new URL(page.url()).pathname!==chatId || !row.at) return;
  return {key:row.key,at:row.at};
}

const requestPath=(chatId:string)=>"/tmp/max26-review-"+chatId.slice(2);

export async function requestReview(request:ReviewRequest) {
  const {chatId}=request;
  if(!/^\/-\d+$/.test(chatId)) throw Error("Проверьте чат.");
  const state:State|undefined=await readPublicationState();
  if(!state) throw Error("Publication state not found");
  validateReview(state,request);
  const online=await new Promise<boolean>(resolve=>{
    const socket=connect(socketName("worker"));
    socket.once("connect",()=>{socket.destroy();resolve(true);});
    socket.once("error",()=>resolve(false));
  });
  if(online && state.pending===chatId) throw Error("Планировщик уже выполняет сверку.");
  await writeFile(requestPath(chatId),JSON.stringify(request),{mode:0o600,flag:"wx"}).catch(error=>{
    if(error.code==="EEXIST") throw Error("Запрос на сверку уже принят.");
    throw error;
  });
  if(online) return;
  const worker=spawn(process.execPath,["scripts/worker.ts","--resume"],{detached:true,stdio:"ignore"});
  worker.unref();
}

export async function takeReview(state:State,chatId:string) {
  const path=requestPath(chatId);
  const data=await readFile(path,"utf8").catch((error:NodeJS.ErrnoException)=>{
    if(error.code==="ENOENT") return;
    throw error;
  });
  if(!data) return;
  await unlink(path);
  const request:ReviewRequest=JSON.parse(data);
  if(request.chatId!==chatId) throw Error("Проверьте чат.");
  validateReview(state,request);
  return request;
}

export async function reviewRequested(page:Page,state:State,rules:Rules,chatId:string) {
  const context={scope:"mailing" as const,stage:"Сверка",chatId,campaign:state.reviews?.[chatId]?.campaign};
  try{
    let request=await takeReview(state,chatId);
    const pending=state.reviews?.[chatId];
    if(!request && pending?.automatic){
      request={chatId,campaign:pending.campaign,at:pending.at,choice:"check"};
      delete pending.automatic;
      await savePublicationState(state);
    }
    if(!request) return;
    await check(page);
    if(request.choice==="check"){
      if(new URL(page.url()).pathname!==chatId)
        await page.goto("https://web.max.ru"+chatId,{waitUntil:"domcontentloaded"});
      await waitForChat(page,chatId);
    }
    if(await reconcileMailing(page.context(),state,rules,chatId,request)) return;
  }catch(error){
    await logEvent({...context,level:"warning",message:"Сверка не завершена",detail:"Проверьте публикацию в MAX."});
    return;
  }
  await logEvent({...context,level:"warning",message:"Публикация не подтверждена",detail:"Чат остаётся на сверке."});
}
