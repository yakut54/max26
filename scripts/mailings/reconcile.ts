import type { BrowserContext, Page } from "playwright";
import { randomInt } from "node:crypto";
import { readFile, writeFile, unlink } from "node:fs/promises";
import { catalog, material } from "../db/catalog.ts";
import { readPublicationState, savePublicationState } from "../db/state-store.ts";
import { socketName } from "../db/workspace.ts";
import { currentReview, resolveReview, validateReview, type ReviewRequest } from "../scheduler/mailing-review.ts";
import type { Rules, State } from "../scheduler/scheduler.ts";
import { readMailingReceipt } from "./receipt.ts";
import { errorLabel } from "../events/event-model.ts";
import { formatTime } from "../scheduler/scheduler.ts";
import { logEvent } from "../events/event-store.ts";
import { check } from "./publication-guard.ts";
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
  const receipt=command.choice==="check" ? await readMailingReceipt(context,chatId,await material(started.version),at) : undefined;
  if(receipt) await logEvent({scope:"mailing",level:"info",stage:"Сверка",campaign,chatId,chatName:chat.name,
    message:"Пост найден в истории MAX",detail:formatTime(receipt.at)});
  resolveReview(state,command,{
    ...rules,sendIntervalSeconds:{min:item.min*60,max:item.max*60},
  },Date.now(),randomInt,receipt);
  await savePublicationState(state);
  const message=command.choice==="absent" ? "Пользователь подтвердил отсутствие поста" :
    command.choice==="published" ? "Пользователь подтвердил публикацию" : "Публикация подтверждена по истории MAX";
  await logEvent({scope:"mailing",level:"info",stage:"Сверка",campaign,chatId,chatName:chat.name,message,
    detail:command.choice==="absent"?"Чат возвращён в очередь":"Запись сохранена в базе"});
  return true;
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

const retryDelays = [15000, 30000, 60000];

export function reviewRetry(at: number, attempts: number) {
  return at + (retryDelays[attempts - 1] ?? 15 * 60000);
}

export async function reviewRequested(page:Page,state:State,rules:Rules,chatId:string) {
  const pending=state.reviews?.[chatId];
  if(!pending) return;
  const context={scope:"mailing" as const,stage:"Сверка",chatId,campaign:pending.campaign};
  let request:ReviewRequest|undefined;
  try {
    request=await takeReview(state,chatId);
    if(!request && (pending.nextAt??0)>Date.now()) return;
    request??={chatId,campaign:pending.campaign,at:pending.at,choice:"check"};
    const attempts=(pending.attempts??0)+1;
    await logEvent({...context,level:"info",message:"Проверяем историю MAX",detail:"Попытка №"+attempts});
    await check(page);
    if(await reconcileMailing(page.context(),state,rules,chatId,request)) return;
    throw Error("Рассылка или чат недоступны.");
  } catch(error) {
    if(state.reviews?.[chatId]!==pending) throw error;
    const reason=error instanceof Error && /^[А-ЯЁ]/.test(error.message) ? error.message : errorLabel(error);
    pending.attempts=(pending.attempts??0)+1;
    pending.nextAt=reviewRetry(Date.now(),pending.attempts);
    pending.reason=reason;
    await savePublicationState(state);
    await logEvent({...context,level:"warning",message:"Сверка не завершена",
      detail:"Попытка №"+pending.attempts+" · "+reason+" · Повтор "+formatTime(pending.nextAt)});
  }
}
