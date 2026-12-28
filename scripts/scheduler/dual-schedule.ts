import { nextPassAt, type Campaign, type State, type Rules } from "./scheduler.ts";
import { queue, type Adapter, processChat } from "./dual.ts";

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
