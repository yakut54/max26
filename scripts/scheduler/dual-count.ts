import { queue, queues, type Dual } from "./dual.ts";
import type { Campaign, Check, Counter, Publication } from "./scheduler.ts";

type Row = {key:string;incoming:boolean;outgoing:boolean;advertisement:boolean;minute?:number};

function progress(rows:Row[], prior:Publication|undefined, limit:number, confirmedAt?:number){
  const previous=prior?.counter;
  const start=prior?rows.findIndex(row=>row.key===prior.key):-1;
  const anchor=previous?rows.findIndex(row=>row.key===previous.anchor):-1;
  const keys=new Set(previous?.keys);
  const baseline=previous?.baseline??0;
  const eligible=(row:Row)=>row.incoming&&!row.outgoing;
  let connected=!prior||start>=0||anchor>=0;
  if(connected){
    for(const row of rows.slice((start>=0?start:anchor)+1)){
      if(eligible(row)) keys.add(row.key);
    }
  }else if(prior){
    const since=confirmedAt??previous?.observedAt??(/^-\d{13}$/.test(prior.key)?-Number(prior.key):undefined);
    let newer=Infinity;
    for(let i=rows.length-1;since!==undefined&&i>=0;i--){
      const row=rows[i];
      if(!eligible(row)) continue;
      if(row.minute===undefined||row.minute>newer) break;
      if(row.minute<=since){
        connected=true;
        break;
      }
      newer=row.minute;
      keys.add(row.key);
    }
  }
  const value=Math.min(limit,baseline+keys.size);
  return {value,keys,baseline,connected,start};
}

function count(rows:Row[], prior:Publication|undefined, limit:number, at:number, gap?:Counter["gap"], confirmedAt?:number){
  const {value,keys,baseline,connected,start}=progress(rows,prior,limit,confirmedAt);
  if(prior&&(connected||value>=limit||keys.size>(prior.counter?.keys.length??0))){
    prior.counter={anchor:rows.at(-1)!.key,keys:[...keys].slice(0,limit),baseline,observedAt:at,
      gap:value>=limit||start>=0?undefined:gap??prior.counter?.gap};
  }else if(prior?.counter&&gap){
    prior.counter.gap=gap;
  }
  return value;
}

export function enoughHistory(dual:Dual,chatId:string,id:Campaign,rows:Row[],confirmed?:ReadonlyMap<string,number>){
  const shared=dual.shared[chatId];
  if(shared){
    const common=progress(rows,shared,10,confirmed?.get(shared.key));
    if(common.value<10) return common.connected;
  }
  const prior=queue(dual,id).history[chatId];
  const current=progress(rows,prior,25,prior&&confirmed?.get(prior.key));
  return current.value>=25||!!prior&&current.connected;
}

export function checkCounts(dual:Dual,chatId:string,id:Campaign,rows:Row[],at:number,gap?:Counter["gap"],confirmed?:ReadonlyMap<string,number>):Omit<Check,"at">{
  const shared=dual.shared[chatId];
  const latest=rows.findLast(row=>row.outgoing&&(row.advertisement||row.key===shared?.key));
  const latestIndex=latest?rows.indexOf(latest):-1;
  const sharedIndex=rows.findIndex(row=>row.key===shared?.key);
  const manualAt=shared?.key.startsWith("manual:") ? confirmed?.get(shared.key) : undefined;
  const knownManual=manualAt!==undefined && latest?.minute!==undefined && latest.minute<=manualAt+120000;
  if(latest&&latest.key!==shared?.key&&latestIndex>sharedIndex&&!knownManual){
    for(const q of queues(dual)) q.checks[chatId]={at,reason:"newer_publication"};
    return {reason:"newer_publication"};
  }
  const common=shared?count(rows,shared,10,at,gap,confirmed?.get(shared.key)):10;
  for(const q of queues(dual)){
    if(q.targets&&!q.targets.includes(chatId)) continue;
    const prior=q.history[chatId];
    const progress=count(rows,prior,25,at,gap,prior&&confirmed?.get(prior.key));
    const reason=progress<25?"threshold":common<10?"shared":"ready";
    q.checks[chatId]={at,reason,count:progress,threshold:25,shared:common,gap:prior?.counter?.gap??shared?.counter?.gap};
  }
  return queue(dual,id).checks[chatId];
}
