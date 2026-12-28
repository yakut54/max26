import { test } from "node:test";
import assert from "node:assert/strict";
import { schedule } from "../scheduler/scheduler.ts";
import { report } from "../history.ts";
import { accumulate, firstPublicationCount } from "../max/chat-history.ts";
import { prohibitsLinks } from "../max/pinned-rules.ts";
import { rules, initial } from "./scheduler-fixture.ts";

test("first publication counts incoming messages excluding our advertisements",()=>{
  const rows=Array.from({length:25},(_,index)=>({
    key:String(index),index,incoming:true,outgoing:false,advertisement:false,media:false,bold:0,minute:undefined
  }));
  assert.equal(firstPublicationCount(rows),25);
  rows[0].advertisement=true;
  rows[1].incoming=false;
  assert.equal(firstPublicationCount(rows),24);
  rows[0].incoming=false;
  rows[0].outgoing=true;
  assert.equal(firstPublicationCount(rows),23);
});

test("only restrictions on links count in pinned text",()=>{
  assert.equal(prohibitsLinks("ПАРФЮМ ЗАПРЕЩЕНО 🚫"),false);
  assert.equal(prohibitsLinks("Ссылки разрешены. Парфюм запрещён"),false);
  assert.equal(prohibitsLinks("Реклама запрещена"),false);
  assert.equal(prohibitsLinks("Ссылки запрещены"),true);
  assert.equal(prohibitsLinks("Запрещено размещать ссылки"),true);
  assert.equal(prohibitsLinks("ССЫЛКИ СТРОГО ВЗАИМНО"),true);
});

test("counter survives restart, overlapping rows and a missing anchor",()=>{
  const rows=(from:number,to:number)=>Array.from({length:to-from+1},(_,i)=>({
    key:String(from+i),index:i,incoming:true,outgoing:false,advertisement:false,media:false,bold:0,minute:undefined
  }));
  const prior:import("../scheduler/scheduler.ts").Publication={key:"0",threshold:35};
  prior.counter=accumulate(rows(0,18),prior,1000);
  assert.equal(prior.counter?.keys.length,18);
  const restored=JSON.parse(JSON.stringify(prior));
  restored.counter=accumulate(rows(11,24),restored,2000);
  assert.equal(restored.counter.keys.length,24);
  restored.counter=accumulate(rows(11,24),restored,3000);
  assert.equal(restored.counter.keys.length,24);
  restored.counter=accumulate(rows(50,60),restored,4000,null,undefined,"overlap");
  assert.equal(restored.counter.keys.length,24);
  assert.equal(restored.counter.gap,"overlap");
  const more=rows(60,73);
  more[1].advertisement=true;
  more[2].incoming=false;
  restored.counter=accumulate(more,restored,5000);
  assert.equal(restored.counter.keys.length,35);
  assert.equal(restored.counter.gap,undefined);
  more[3].outgoing=true;
  more[3].advertisement=true;
  assert.equal(accumulate(more,restored,6000),undefined);
});

test("legacy count is a lower bound and only newer messages are added",()=>{
  const prior={key:"post",threshold:33};
  const rows=[0,1,2,3].map(index=>({key:String(index),index,incoming:true,outgoing:false,advertisement:false,media:false,bold:0,minute:index*60000}));
  const result=accumulate(rows,prior,240000,1,{reason:"threshold",at:120005,count:18},"missing")!;
  assert.equal(result.baseline+result.keys.length,19);
  assert.deepEqual(result.keys,["3"]);
  assert.equal(result.anchor,"3");
});

test("history retains previous sends across restarts and separates identical titles",async()=>{
  let now=100;
  let state=initial();
  state.history["1"]={key:"-1798125126244",threshold:38};
  assert.equal(report(state).chats[0].entries[0].at,1798125126244);
  for (let round=0;round<2;round++) {
    state.nextAt=now;
    await schedule(state,rules,{
      async prepare(){return true},
      async send(chat){return chat.id+"-"+round},
      async save(){}
    },now+100000,{now:()=>now,wait:async ms=>{now+=ms},draw:min=>min});
    state=JSON.parse(JSON.stringify(state));
  }
  const result=report(state);
  assert.deepEqual(result.chats.map(c=>c.entries.length),[3,2]);
  assert.equal(result.chats[0].entries[0].source,"snapshot");
  assert.equal(result.chats[1].entries[1].source,"confirmed");
  assert.equal(JSON.stringify(result).includes('"key"'),false);
});

test("skipped chats show the count without recording a publication",async()=>{
  let now=0;
  const state=initial();
  await schedule(state,rules,{
    async prepare(){return {reason:"threshold",count:12}},
    async send(){assert.fail()},
    async save(){}
  },1000,{now:()=>now,wait:async ms=>{now+=ms},draw:min=>min});
  assert.equal(report(state).chats[0].check?.count,12);
  assert.equal(report(state).chats[0].entries.length,0);
});
