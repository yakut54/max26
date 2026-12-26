import { queue, queues, type Dual } from "./dual.ts";
import type { Campaign, Check, Counter, Publication } from "./scheduler.ts";

type Row = {key:string;incoming:boolean;outgoing:boolean;advertisement:boolean;minute?:number};

function count(rows:Row[], prior:Publication|undefined, limit:number, at:number, gap?:Counter["gap"]){
  const previous=prior?.counter;
  const start=prior?rows.findIndex(row=>row.key===prior.key):-1;
  const anchor=previous?rows.findIndex(row=>row.key===previous.anchor):-1;
  const keys=new Set(previous?.keys);
  const baseline=previous?.baseline??0;
  const eligible=(row:Row)=>row.incoming&&!row.outgoing;
  const fresh=rows.slice(start+1).filter(eligible);
  if(start>=0||!prior){
    for(const row of fresh) keys.add(row.key);
  }else if(anchor>=0){
    for(const row of rows.slice(anchor+1).filter(eligible)) keys.add(row.key);
  }else if(previous||/^-\d{13}$/.test(prior.key)){
    const since=previous?.observedAt??-Number(prior.key);
    let newer=Infinity;
    for(const row of rows.slice().reverse()){
      if(!eligible(row)) continue;
      if(row.minute===undefined||row.minute<=since||row.minute>newer) break;
      newer=row.minute;
      keys.add(row.key);
    }
  }
  const value=Math.min(limit,baseline+keys.size);
  if(prior){
    prior.counter={anchor:rows.at(-1)!.key,keys:[...keys].slice(0,limit),baseline,observedAt:at,
      gap:value>=limit||start>=0?undefined:gap??previous?.gap};
  }
  return value;
}

export function enoughHistory(dual:Dual,chatId:string,rows:Row[]){
  const latest=dual.shared[chatId];
  const seen=(post?:Publication)=>!post||rows.some(row=>row.key===post.key||row.key===post.counter?.anchor)||
    !!post.counter&&post.counter.baseline+post.counter.keys.length>=post.threshold;
  const incoming=rows.filter(row=>row.incoming&&!row.outgoing).length;
  return seen(latest)&&queues(dual).every(q=>{
    if(q.targets&&!q.targets.includes(chatId)) return true;
    const post=q.history[chatId];
    return post?seen(post):incoming>=25;
  });
}

export function checkCounts(dual:Dual,chatId:string,id:Campaign,rows:Row[],at:number,gap?:Counter["gap"]):Omit<Check,"at">{
  const shared=dual.shared[chatId];
  const latest=rows.findLast(row=>row.outgoing&&(row.advertisement||row.key===shared?.key));
  const latestIndex=latest?rows.indexOf(latest):-1;
  const sharedIndex=rows.findIndex(row=>row.key===shared?.key);
  if(latest&&latest.key!==shared?.key&&latestIndex>sharedIndex){
    for(const q of queues(dual)) q.checks[chatId]={at,reason:"newer_publication"};
    return {reason:"newer_publication"};
  }
  const common=shared?count(rows,shared,10,at,gap):10;
  for(const q of queues(dual)){
    if(q.targets&&!q.targets.includes(chatId)) continue;
    const prior=q.history[chatId];
    const progress=count(rows,prior,25,at,gap);
    const reason=progress<25?"threshold":common<10?"shared":"ready";
    q.checks[chatId]={at,reason,count:progress,threshold:25,shared:common,gap:prior?.counter?.gap??shared?.counter?.gap};
  }
  return queue(dual,id).checks[chatId];
}
