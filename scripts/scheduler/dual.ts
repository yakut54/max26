import { journalFor, type Campaign, type Check, type Material, type Publication, type State, type Chat, type Rules } from "./scheduler.ts";

export type Queue = {
  nextBanner?:string;
  lastBanner?:string;
  nextAt?:number;
  interval?:string;
  lastSent?:number;
  targets?:string[];
  history:Record<string,Publication>;
  checks:Record<string,Check>;
  cursor:number;
  pass:number;
  pausedAt?:number;
};

export type Dual = {
  extra?:Record<number,Queue>;
  first:Queue;
  second:Queue;
  active:Campaign;
  lastChecked?:Campaign;
  pending?:Campaign;
  pausedAt?:number;
  sentInRound:boolean;
  completed:Campaign[];
  nextAt:number;
  waitReason?:"interval"|"empty";
  shared:Record<string,Publication>;
  materials:Record<string,Material>;
  versions:Record<Campaign,string>;
};

export function queue(dual:Dual,id:Campaign) {
  if(id===1) return dual.first;
  if(id===2) return dual.second;
  dual.extra??={};
  return dual.extra[id]??={history:{},checks:{},cursor:0,pass:1};
}

export function queues(dual:Dual){
  return [dual.first,dual.second,...Object.values(dual.extra??{})];
}

export function emptyDual(state: State): Dual {
  return {
    first:{history:state.history,checks:state.checks??{},cursor:state.cursor,pass:state.pass??1,pausedAt:state.pausedAt},
    second:{history:{},checks:{},cursor:0,pass:1},
    active:1,completed:[],sentInRound:false,nextAt:state.nextAt,shared:{},materials:{},
    versions:{}
  };
}

export function migrate(state:State, first:Material, second:Material) {
  if(state.pending) throw Error("Unresolved publication");
  state.journal=journalFor(state);
  const dual = state.dual ?? emptyDual(state);
  if(!state.dual){
    for(const [id,prior] of Object.entries(state.history)){
      dual.shared[id]={key:prior.key,threshold:10};
      const check=dual.first.checks[id];
      if(check&&check.count!==undefined&&["ready","threshold"].includes(check.reason)){
        check.shared=Math.min(10,check.count);
      }
    }
  }
  for(const [id,material] of [[1,first],[2,second]] as const){
    dual.versions[id]=material.version;
    dual.materials[material.version]={version:material.version,text:material.text,mime:material.mime};
  }
  state.dual=dual;
  return dual;
}

export type Adapter = {
  log?(event:import("../events/event-model.ts").LogEvent):Promise<void>;
  autopost?: (config:import("../autopost/autopost-model.ts").Autopost, now:number, revision:number)=>Promise<boolean>;
  prepare(chat:Chat,id:Campaign):Promise<Omit<Check,"at">>;
  send(chat:Chat,id:Campaign,allowed:()=>boolean):Promise<string|undefined>;
  review?(chatId:string):Promise<void>;
  save(state:State):Promise<void>;
  paused(id:Campaign):Promise<boolean>;
  pausedAll?():Promise<boolean>;
  afterConfirm?(chat:Chat,key:string):Promise<void>;
};

export async function processChat(state:State,rules:Rules,adapter:Adapter,chat:Chat,id:Campaign,end:number,
  now:()=>number,draw:(min:number,max:number)=>number,also?:()=>boolean){
  const dual=state.dual;
  const paused=async()=>await adapter.pausedAll?.()||await adapter.paused(id);
  if(!dual||state.pending||now()<dual.nextAt||now()>=end||await paused()) return false;
  const q=queue(dual,id);
  // "also" narrows the send window further, for example to the working hours of one campaign.
  const allowed=()=>now()<end&&(!also||also());
  const result=await adapter.prepare(chat,id);
  if(!allowed()||await paused()){
    await adapter.log?.({scope:"mailing",level:"info",campaign:id,chatId:chat.id,chatName:chat.name,
      stage:"Проверка перед отправкой",message:"Проверка прервана. Изменились настройки, расписание или пауза"});
    return false;
  }
  q.checks[chat.id]={...result,at:now()};
  if(result.reason==="ready"){
    if(result.count!==25||result.shared!==10) throw Error("Unverified counters");
    state.pending=chat.id;
    dual.pending=id;
    await adapter.save(state);
    if(!allowed()||await paused()){
      delete state.pending;
      delete dual.pending;
      await adapter.save(state);
      await adapter.log?.({scope:"mailing",level:"info",campaign:id,chatId:chat.id,chatName:chat.name,
        stage:"Отправка",message:"Отменена до нажатия кнопки. Изменились условия отправки"});
      return false;
    }
    const key=await adapter.send(chat,id,allowed);
    q.lastBanner=dual.versions[id];
    delete q.nextBanner;
    const known = key && state.journal?.some(entry=>entry.chatId===chat.id&&entry.key===key);
    if(!key || known){
      state.reviews??={};
      state.reviews[chat.id]={campaign:id,at:q.checks[chat.id].at,version:dual.versions[id],automatic:true};
      q.checks[chat.id]={at:now(),reason:"newer_publication"};
      dual.nextAt=now()+60000;
      delete state.pending;
      delete dual.pending;
      await adapter.save(state);
      await adapter.log?.({scope:"mailing",level:"warning",campaign:id,chatId:chat.id,chatName:chat.name,
        stage:"Сверка",message:known?"MAX показал уже учтённый пост":"Ожидаем подтверждение MAX",
        detail:"Проверим историю. Остальные чаты доступны."});
      return true;
    }
    confirmMailing(state,chat.id,id,key,now(),rules,draw);
    if(adapter.afterConfirm){
      try {
        await adapter.save(state);
      } catch {
        await adapter.log?.({scope:"mailing",level:"error",campaign:id,chatId:chat.id,chatName:chat.name,
          stage:"Запись в базу",message:"Не удалось сохранить подтверждение",detail:"Повторяем запись без отправки"});
        await adapter.save(state);
      }
      await adapter.afterConfirm(chat,key).catch(()=>{});
    }
  }
  return true;
}

export function confirmMailing(state:State,chatId:string,id:Campaign,key:string,at:number,rules:Rules,
  draw:(min:number,max:number)=>number){
    const dual=state.dual!;
    const review=state.reviews?.[chatId];
    const pending=state.pending===chatId&&dual.pending===id;
    if(!key||(!pending&&review?.campaign!==id)||state.journal!.some(e=>e.chatId===chatId&&e.key===key))
      throw Error("Unconfirmed publication");
    const q=queue(dual,id);
    const threshold=rules.messagesBetweenPublications.max;
    q.history[chatId]={key,threshold};
    dual.shared[chatId]={key,threshold:10};
    const entry={chatId,key,threshold,at,source:"confirmed" as const,campaign:id,version:review?.version??dual.versions[id]};
    const index=review ? state.journal!.findIndex(item=>item.at!==null&&item.at>at) : -1;
    if(index<0) state.journal!.push(entry);
    else state.journal!.splice(index,0,entry);
    q.checks[chatId]={at,reason:"confirmed",count:0,shared:0,threshold};
    for(const otherQueue of queues(dual)){
      const other=otherQueue.checks[chatId];
      if(!other||otherQueue===q) continue;
      other.shared=0;
      if(other.reason==="ready") other.reason="shared";
    }
    dual.sentInRound=true;
    if(q.interval){
      q.lastSent=Math.max(q.lastSent??0,at);
      q.nextAt=Math.max(q.nextAt??0,at+1000*draw(rules.sendIntervalSeconds.min,rules.sendIntervalSeconds.max+1));
      dual.nextAt=Math.max(dual.nextAt,at+60000);
    }else dual.nextAt=at+1000*draw(rules.sendIntervalSeconds.min,rules.sendIntervalSeconds.max+1);
    dual.waitReason="interval";
    if(pending){delete state.pending;delete dual.pending;}
    if(review) delete state.reviews![chatId];
}
