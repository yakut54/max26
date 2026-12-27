import { test } from "node:test";
import assert from "node:assert/strict";
import { migrate, scheduleDual, processChat } from "./dual.ts";
import { checkCounts, enoughHistory } from "./dual-count.ts";
import { report } from "./history.ts";
import { postRef, validPostUrl } from "./post-ref.ts";
import type { State, Campaign } from "./scheduler.ts";

const rules={
  sendIntervalSeconds:{min:60,max:180},
  messagesBetweenPublications:{min:25,max:25}
};
const first={version:"a",text:"first",mime:"image/webp"};
const second={version:"b",text:"second",mime:"image/jpeg"};
const state=():State=>({
  chats:Array.from({length:19},(_,i)=>({id:String(i),name:"chat "+i})),
  history:{},cursor:0,nextAt:0
});
const row=(key:string,own=false)=>({key,incoming:!own,outgoing:own,advertisement:own});
const incoming=(from:number,n:number)=>Array.from({length:n},(_,i)=>row(String(from+i)));

test("migration retains the original history and never resets the second queue on restart",()=>{
  const original=state();
  original.history["1"]={key:"a",threshold:25};
  original.cursor=9;
  const dual=migrate(original,first,second);
  assert.equal(dual.first.cursor,9);
  assert.equal(dual.shared["1"].key,"a");
  assert.equal(original.journal?.length,1);
  dual.second.cursor=8;
  const restored:State=JSON.parse(JSON.stringify(original));
  assert.equal(migrate(restored,first,second).second.cursor,8);
  assert.equal(report(restored).chats[1].entries.length,1);
});

test("both counters skip our posts and a second post does not reset the first counter",()=>{
  const s=state();
  s.history["1"]={key:"a",threshold:25};
  const dual=migrate(s,first,second);
  const before=[row("a",true),...incoming(0,10)];
  const check=checkCounts(dual,"1",1,before,100);
  assert.equal(check.count,10);
  assert.equal(check.shared,10);
  dual.second.history["1"]={key:"b",threshold:25};
  dual.shared["1"]={key:"b",threshold:10};
  const after=[...before,row("b",true),...incoming(10,15)];
  assert.equal(checkCounts(dual,"1",1,after,200).reason,"ready");
  assert.equal(dual.second.checks["1"].count,15);
  assert.equal(checkCounts(dual,"1",1,after,300).count,25);
  assert.equal(dual.second.checks["1"].count,15);
});

test("first send still requires ten foreign posts after the other campaign",()=>{
  const s=state();
  s.history["1"]={key:"a",threshold:25};
  const dual=migrate(s,first,second);
  const rows=[...incoming(0,25),row("a",true),...incoming(25,9)];
  assert.equal(checkCounts(dual,"1",2,rows,100).reason,"shared");
  assert.equal(checkCounts(dual,"1",2,[...rows,row("34")],200).reason,"ready");
  assert.equal(checkCounts(dual,"1",1,[...rows,row("unknown",true)],300).reason,"newer_publication");
});

test("the current campaign can stop at 25 verified messages without finding older posts",()=>{
  const s=state();
  s.history["1"]={key:"a",threshold:25};
  const dual=migrate(s,first,second);
  dual.second.history["1"]={key:"b",threshold:25};
  const confirmed=new Map([["a",60000]]);
  const rows=incoming(0,25).map((item,i)=>({...item,minute:(i+2)*60000}));
  assert.equal(enoughHistory(dual,"1",1,rows.slice(1),confirmed),false);
  assert.equal(enoughHistory(dual,"1",1,rows,confirmed),true);
  assert.equal(dual.first.history["1"].counter,undefined);
  assert.equal(checkCounts(dual,"1",1,rows,1800000,undefined,confirmed).reason,"ready");
  assert.equal(dual.second.checks["1"].count,0);
  assert.equal(checkCounts(dual,"1",2,rows,1800000,undefined,confirmed).count,0);
});

test("a verified timestamp before the post ends the scan even without the original key",()=>{
  const s=state();
  s.history["1"]={key:"a",threshold:25};
  const dual=migrate(s,first,second);
  const confirmed=new Map([["a",60000]]);
  const rows=incoming(0,20).map((item,i)=>({...item,minute:55000+i*1000}));
  assert.equal(enoughHistory(dual,"1",1,rows,confirmed),true);
  const result=checkCounts(dual,"1",1,rows,100000,undefined,confirmed);
  assert.equal(result.count,14);
  assert.equal(result.shared,10);
  assert.equal(result.reason,"threshold");
  assert.equal(checkCounts(dual,"1",1,rows,110000,undefined,confirmed).count,14);
  const other=migrate({...state(),history:{"1":{key:"a",threshold:25}}},first,second);
  assert.equal(enoughHistory(other,"1",1,rows.slice(6),confirmed),false);
  assert.equal(enoughHistory(other,"1",1,rows.map(row=>({...row,minute:undefined})),confirmed),false);
});

test("a visible shared post decides the ten-message limit without scrolling further",()=>{
  const s=state();
  s.history["1"]={key:"a",threshold:25};
  const dual=migrate(s,first,second);
  dual.shared["1"]={key:"b",threshold:10};
  dual.second.history["1"]={key:"b",threshold:25};
  const rows=[...incoming(0,16),row("b",true),...incoming(16,9)];
  assert.equal(enoughHistory(dual,"1",1,rows),true);
  assert.equal(checkCounts(dual,"1",1,rows,100).shared,9);
  assert.equal(dual.first.checks["1"].reason,"threshold");
  assert.equal(enoughHistory(dual,"1",1,[...rows,row("25")]),false);
  assert.equal(enoughHistory(dual,"1",1,[row("a",true),...rows,row("25")]),true);
  assert.equal(checkCounts(dual,"1",1,[row("a",true),...rows,row("25")],200).reason,"ready");
});

test("a gap preserves proven counts without crediting an unconnected fragment",()=>{
  const s=state();
  s.history["1"]={key:"a",threshold:25};
  const dual=migrate(s,first,second);
  checkCounts(dual,"1",1,[row("a",true),...incoming(0,7)],100);
  const result=checkCounts(dual,"1",1,incoming(50,25),200,"overlap");
  assert.equal(result.count,7);
  assert.equal(result.shared,7);
  assert.equal(result.reason,"threshold");
});

function simulation(){
  let now=0;
  const s=state();
  const dual=migrate(s,first,second);
  const visits:string[]=[];
  const sent:number[]=[];
  const paused=new Set<Campaign>();
  const clock={now:()=>now,wait:async(ms:number)=>{now+=ms},draw:(min:number)=>min};
  const adapter={
    async prepare(chat:State["chats"][number],id:Campaign){
      visits.push(id+"-"+chat.id);
      return {reason:"threshold"};
    },
    async send(){sent.push(now);return String(now)},
    async save(){},
    async paused(id:Campaign){return paused.has(id)}
  };
  return {s,dual,visits,sent,paused,clock,adapter};
}

test("19 checks per campaign then a daytime pause on an empty round",async()=>{
  const {s,dual,visits,clock,adapter}=simulation();
  await scheduleDual(s,rules,adapter,900000,clock);
  assert.equal(visits.length,38);
  assert.deepEqual(visits.slice(18,21),["1-18","2-0","2-1"]);
  assert.equal(dual.nextAt,900000);
  assert.equal(dual.waitReason,"empty");
  await scheduleDual(s,rules,adapter,900001,clock);
  assert.equal(visits[38],"1-0");
});

test("a shared send interval applies across the boundary between campaigns",async()=>{
  const {s,dual,sent,clock,adapter}=simulation();
  dual.first.cursor=18;
  adapter.prepare=async()=>({reason:"ready",count:25,shared:10});
  await scheduleDual(s,rules,adapter,60001,clock);
  assert.deepEqual(sent,[0,60000]);
  assert.deepEqual(s.journal?.map(entry=>entry.campaign),[1,2]);
  assert.equal(s.journal?.[1].version,"b");
});

test("independent pauses preserve the cursor and both paused queues do no work",async()=>{
  const {s,dual,visits,paused,clock,adapter}=simulation();
  dual.first.cursor=5;
  paused.add(1);
  await scheduleDual(s,rules,adapter,1000,clock);
  assert.equal(visits.length,19);
  assert.equal(dual.first.cursor,5);
  paused.add(2);
  await scheduleDual(s,rules,adapter,901000,clock);
  assert.equal(visits.length,19);
  paused.delete(1);
  await scheduleDual(s,rules,adapter,902000,clock);
  assert.equal(visits[19],"1-5");
});
test("post links belong to a single journal entry and never expose the raw key",()=>{
  const publicPost="https://max.ru/channel_gruzidogruzipereezdKrai/AaK2WsIsZ7k";
  assert.equal(validPostUrl(publicPost,"/-80020002774296"),true);
  assert.equal(validPostUrl(publicPost,"/-82893618713150"),false);
  assert.equal(validPostUrl(publicPost+"/extra","/-80020002774296"),false);
  const s=state();
  const entry={chatId:"/-123",key:"-1798267989479",threshold:25,at:123,source:"confirmed" as const};
  s.chats=[{id:entry.chatId,name:"chat"}];
  s.journal=[entry];
  const ref=postRef(entry)!;
  const url="https://max.ru/c/-123/abc_def";
  assert.equal(validPostUrl(url,entry.chatId),true);
  assert.equal(validPostUrl(url,"/-124"),false);
  assert.equal(validPostUrl(url+"/other",entry.chatId),false);
  assert.equal(postRef({...entry,key:"bad"}),undefined);
  const result=report(s,undefined,new Map([[ref,url]])).chats[0].entries[0];
  assert.equal(result.postUrl,url);
  assert.equal(result.ref,ref);
  assert.equal("key" in result,false);
});
test("failure to copy a link cannot repeat an already confirmed send",async()=>{
  const {s,adapter,clock,sent}=simulation();
  adapter.prepare=async()=>({reason:"ready",count:25,shared:10});
  await scheduleDual(s,rules,{...adapter,afterConfirm:async()=>{throw Error("Unavailable")}},1000,clock);
  assert.equal(sent.length,1);
  assert.equal(s.journal?.length,1);
  assert.equal(s.pending,undefined);
});

test("an uncertain send blocks both campaigns across restart",async()=>{
  const {s,dual,clock,adapter}=simulation();
  adapter.prepare=async()=>({reason:"ready",count:25,shared:10});
  adapter.send=async()=>{throw Error("unknown")};
  await assert.rejects(scheduleDual(s,rules,adapter,1000,clock));
  assert.equal(s.pending,"0");
  assert.equal(dual.pending,1);
  await assert.rejects(scheduleDual(JSON.parse(JSON.stringify(s)),rules,adapter,1000,clock));
})

test("manual first publication cannot bypass shared threshold or deadline",async()=>{
  const {s,adapter,clock,sent}=simulation();
  adapter.prepare=async()=>({reason:"shared",count:25,shared:9});
  const send=()=>processChat(s,rules,adapter,s.chats[0],2,1000,clock.now,clock.draw);
  await send();
  assert.deepEqual(sent,[]);
  adapter.prepare=async()=>({reason:"ready",count:25,shared:10});
  await clock.wait(1000);
  assert.equal(await send(),false);
  assert.deepEqual(sent,[]);
});

test("a pause during a check cannot send or advance that campaign",async()=>{
  const {s,dual,adapter,clock,sent,paused}=simulation();
  adapter.prepare=async()=>{
    paused.add(1);
    paused.add(2);
    return {reason:"ready",count:25,shared:10};
  };
  await scheduleDual(s,rules,adapter,1000,clock);
  assert.deepEqual(sent,[]);
  assert.equal(dual.first.cursor,0);
  assert.equal(dual.second.cursor,0);
});

test("global pause finishes an in-flight send and preserves individual settings and remaining delay",async()=>{
  const {s,dual,adapter,clock,paused,sent}=simulation();
  paused.add(2);
  let all=false;
  const controls={...adapter,pausedAll:async()=>all,
    prepare:async()=>({reason:"ready",count:25,shared:10}),
    async send(){all=true;return adapter.send()}};
  await scheduleDual(s,rules,controls,10000,clock);
  assert.equal(dual.pausedAt,0);
  assert.equal(dual.first.cursor,1);
  assert.equal(dual.second.cursor,0);
  assert.equal(dual.second.pausedAt,0);
  assert.equal(s.pending,undefined);
  assert.deepEqual(sent,[0]);
  const restored=JSON.parse(JSON.stringify(s));
  all=false;
  await scheduleDual(restored,rules,controls,70001,clock);
  assert.deepEqual(sent,[0,70000]);
  assert.equal(restored.dual.first.cursor,2);
  assert.equal(restored.dual.second.cursor,0);
});
