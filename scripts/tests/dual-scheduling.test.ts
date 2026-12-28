import { test } from "node:test";
import assert from "node:assert/strict";
import { migrate, processChat } from "../scheduler/dual.ts";
import { scheduleDual } from "../scheduler/dual-schedule.ts";
import { report } from "../history.ts";
import { postRef, validPostUrl } from "../max/post-ref.ts";
import type { State, Campaign } from "../scheduler/scheduler.ts";
import { rules, first, second, state } from "./dual-fixture.ts";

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
