import { errors, type Page } from "playwright";
import { randomInt } from "node:crypto";
import { schedule, journalFor, updateThresholds, type State, type Chat } from "../scheduler/scheduler.ts";
import { readPublicationState, savePublicationState, heartbeat, readWorkerStatus, saveWorkerStatus } from "../db/state-store.ts";
import { migrate } from "../scheduler/dual.ts";
import { scheduleDual } from "../scheduler/dual-schedule.ts";
import { pauseRequested } from "../pause.ts";
import { assertWritableChat } from "../max/read-only-sources.ts";
import { seed, catalog } from "../db/catalog.ts";
import { scheduleIndependent } from "../scheduler/independent.ts";
import { compactAutopostTabs } from "../autopost/autopost-target.ts";
import { withAutopostLock } from "../autopost/autopost-store.ts";
import { permitted, type Catalog } from "../admin/admin-model.ts";
import { type Input, type Editor } from "./publication-editor.ts";
import { guard, check, closing, stopped } from "./publication-guard.ts";
import { createAdapter } from "./publication-adapter.ts";
import { manual } from "./publication-manual.ts";
import { prepare } from "./publication-prepare.ts";
import { send } from "./publication-send.ts";
import { reconcileMailing, takeReview } from "./reconcile.ts";
import { browserInterrupted, isolatePending } from "../scheduler/recovery.ts";
import { logEvent } from "../events/event-store.ts";
import { assertAccount } from "../max/account.ts";

export async function run(page: Page, input: Input, end:number, start:number, live:boolean) {
  const {rules} = input;
  
  const managed=!!process.env.DATABASE_URL&&!!(input.second||input.managed);
  const chats:Chat[] = [];
  if(!managed){
    const config=await catalog();
    if(!config) throw Error("Missing campaign catalog");
    for(const chat of config.chats.filter(permitted)){
      assertWritableChat(chat.name,chat.id);
      chats.push({id:chat.id,name:chat.name});
    }
    if(!chats.length) throw Error("No available chats");
  }
  const state:State = await readPublicationState() ?? {chats,history:{},cursor:0,nextAt:0};
  if(state.pending && managed && live && process.argv.includes("--reconcile")){
    await guard();
    const chatId=state.pending;
    const request=await takeReview(state,chatId);
    if(request && request.choice!=="check") await reconcileMailing(page.context(),state,rules,chatId,request);
    if(state.pending && isolatePending(state)){
      await savePublicationState(state);
      await logEvent({scope:"mailing",level:"warning",stage:"Сверка",chatId,
        campaign:state.reviews?.[chatId].campaign,message:"Проверим отправку по истории MAX. Остальные чаты доступны"});
    }
  }
  if (state.pending || !managed&&state.chats.some(c=>!chats.some(x=>x.id===c.id&&x.name===c.name)))
    throw Error("Unresolved operation or changed list");
  for (const chat of chats) {
    if (!state.chats.some(existing=>existing.id===chat.id)) state.chats.push(chat);
  }
  if(state.dual&&!input.second&&!managed) throw Error("Dual configuration required");
  if(input.second){
    if(!input.message.version||!input.second.version||input.message.version===input.second.version||
      rules.messagesBetweenPublications.min!==25||rules.messagesBetweenPublications.max!==25)
      throw Error("Invalid dual configuration");
    migrate(state,input.message,input.second);
  }
  
  let settings:Catalog;
  const load=async()=>{
    const current=await catalog();
    if(!current) throw Error("Missing campaign catalog");
    settings=current;
    return current;
  };
  if(managed){
    if(input.second) await seed(state,JSON.parse(JSON.stringify(input)));
    const config=await load();
    if(!state.dual){
      const [first,second]=config.campaigns;
      if(!first||!second) throw Error("Missing initial campaigns");
      migrate(state,{...first,mime:""},{...second,mime:""});
    }
    const nav=page.getByRole("navigation");
    if (config.account.startsWith("https://max.ru/u/")) await assertAccount(page.context(), config.account);
    else {
      await nav.getByRole("button",{name:"Settings",exact:true}).click();
      await page.getByText(settings!.account,{exact:true}).waitFor();
    }
    await nav.getByRole("button",{name:/^All/}).click();
    if (config.autopost) {
      await withAutopostLock(()=>compactAutopostTabs(page.context(),config.autopost!))
        .catch(()=>console.warn("Не удалось проверить служебные вкладки MAX."));
    }
  }
  const editor:Editor = {
    page,state,managed,rules,end,settings:()=>settings,message:input.message,
    previous:new Set(),stage:"Открытие чата",
  };
  async function save(state:State) {
    await savePublicationState(state);
  }
  const adapter=createAdapter(editor,input,save);
  if(!live) return manual(editor,adapter,chats,start);
  state.run = {status:"running",end,...(managed?{continuous:true as const}:{})};
  state.journal = journalFor(state);
  if(!state.dual) updateThresholds(state,rules.messagesBetweenPublications);
  await save(state);
  try {
    const worker=await readWorkerStatus();
    if(worker?.failure){
      const {at,incident}=worker.failure;
      delete worker.failure;
      await saveWorkerStatus(worker);
      await logEvent({scope:"system",level:"info",stage:"Планировщик",message:"Работа возобновлена",
        detail:"Сбой "+(incident ?? "до обновления")+" · Простой "+Math.round((Date.now()-at)/1000)+" сек."});
    }
    let lastBeat = Date.now();
    const clock={
      now:Date.now,
      draw:randomInt,
      // An idle wait still honours the emergency stop but leaves the MAX page alone.
      wait:async(ms:number,idle=false)=>{
        await new Promise(resolve=>setTimeout(resolve,Math.min(ms,1000)));
        if(idle) await guard(); else await check(page);
        if(managed && Date.now()-lastBeat>=15000){
          await heartbeat();
          lastBeat=Date.now();
        }
      }
    };
    if(managed){
      if(await scheduleIndependent(state,rules,adapter,end,clock,load)==="restart"){
        // The run stays open: the worker starts the next process at once.
        return;
      }
    }else if(state.dual){
      await scheduleDual(state,rules,adapter,end,clock);
    }else await schedule(state,rules,{
      prepare:(chat,prior)=>prepare(editor,chat,prior),
      send:(chat,allowed)=>send(editor,chat,allowed),
      save,pauseRequested,
    },end,clock);
    state.run.status="finished";
  } catch (error) {
    if(state.pending || stopped || !closing && !(error instanceof errors.TimeoutError)) state.run.status="stopped";
    if(managed && !stopped && !closing && browserInterrupted(error)) state.run.browserFailure=true;
    throw error;
  } finally {
    await save(state);
  }
}
