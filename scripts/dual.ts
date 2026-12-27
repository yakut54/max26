import { journalFor, nextPassAt, type Campaign, type Check, type Material, type Publication, type State, type Chat, type Rules } from "./scheduler.ts";

export type Queue = {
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

export function migrate(state:State, first:Material, second:Material) {
  if(state.pending) throw Error("Unresolved publication");
  state.journal=journalFor(state);
  const dual: Dual = state.dual??{
    first:{history:state.history,checks:state.checks??{},cursor:state.cursor,pass:state.pass??1,pausedAt:state.pausedAt},
    second:{history:{},checks:{},cursor:0,pass:1},
    active:1,completed:[],sentInRound:false,nextAt:state.nextAt,shared:{},materials:{},
    versions:{1:first.version,2:second.version}
  };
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
  log?(event:import("./event-model.ts").LogEvent):Promise<void>;
  autopost?: (config:import("./autopost-model.ts").Autopost, now:number, revision:number)=>Promise<boolean>;
  prepare(chat:Chat,id:Campaign):Promise<Omit<Check,"at">>;
  send(chat:Chat,id:Campaign,allowed:()=>boolean):Promise<string>;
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
    if(!key||state.journal!.some(e=>e.chatId===chat.id&&e.key===key)) throw Error("Unconfirmed publication");
    const at=now();
    const threshold=rules.messagesBetweenPublications.max;
    q.history[chat.id]={key,threshold};
    dual.shared[chat.id]={key,threshold:10};
    state.journal!.push({chatId:chat.id,key,threshold,at,source:"confirmed",campaign:id,version:dual.versions[id]});
    q.checks[chat.id]={at,reason:"confirmed",count:0,shared:0,threshold};
    for(const otherQueue of queues(dual)){
      const other=otherQueue.checks[chat.id];
      if(!other||otherQueue===q) continue;
      other.shared=0;
      if(other.reason==="ready") other.reason="shared";
    }
    dual.sentInRound=true;
    if(q.interval){
      q.lastSent=at;
      q.nextAt=at+1000*draw(rules.sendIntervalSeconds.min,rules.sendIntervalSeconds.max+1);
      dual.nextAt=at+60000;
    }else dual.nextAt=at+1000*draw(rules.sendIntervalSeconds.min,rules.sendIntervalSeconds.max+1);
    dual.waitReason="interval";
    delete state.pending;
    delete dual.pending;
    if(adapter.afterConfirm){
      await adapter.save(state);
      await adapter.afterConfirm(chat,key).catch(()=>{});
    }
  }
  return true;
}

export async function scheduleDual(state:State,rules:Rules,adapter:Adapter,end:number,
  clock:{now:()=>number;wait:(ms:number)=>Promise<unknown>;draw:(min:number,max:number)=>number}){
  const dual=state.dual;
  if(!dual||state.pending||!state.chats.length||new Set(state.chats.map(c=>c.id)).size!==state.chats.length)
    throw Error("Unresolved operation or invalid queue");
  const allowed=()=>clock.now()<end;
  const ids=[1,2] as const;
  while(allowed()){
    if(await adapter.pausedAll?.()){
      if(dual.pausedAt===undefined){
        dual.pausedAt=clock.now();
        await adapter.save(state);
      }
      await clock.wait(Math.max(0,Math.min(1000,end-clock.now())));
      continue;
    }
    if(dual.pausedAt!==undefined){
      dual.nextAt=clock.now()+Math.max(0,dual.nextAt-dual.pausedAt);
      delete dual.pausedAt;
      await adapter.save(state);
    }
    const active:Campaign[]=[];
    let changed=false;
    for(const id of ids){
      const q=queue(dual,id);
      const paused=await adapter.paused(id);
      if(!paused) active.push(id);
      if(paused!==(q.pausedAt!==undefined)){
        q.pausedAt=paused?clock.now():undefined;
        changed=true;
      }
    }
    if(active.length&&!active.includes(dual.active)){
      dual.active=active[0];
      changed=true;
    }
    if(changed) await adapter.save(state);
    if(!active.length||dual.nextAt>clock.now()){
      await clock.wait(Math.max(0,Math.min(1000,end-clock.now(),active.length?dual.nextAt-clock.now():1000)));
      continue;
    }
    const id=dual.active;
    dual.waitReason=undefined;
    const q=queue(dual,id);
    const chat=state.chats[q.cursor];
    if(!await processChat(state,rules,adapter,chat,id,end,clock.now,clock.draw)) continue;
    q.cursor++;
    if(q.cursor===state.chats.length){
      q.cursor=0;
      q.pass++;
      if(!dual.completed.includes(id)) dual.completed.push(id);
      const next=active.find(candidate=>!dual.completed.includes(candidate));
      if(next) dual.active=next;
      else{
        dual.nextAt=nextPassAt(clock.now(),dual.nextAt);
        dual.waitReason=dual.sentInRound?"interval":"empty";
        dual.sentInRound=false;
        dual.completed=[];
        dual.active=active[0];
      }
    }
    await adapter.save(state);
  }
}
