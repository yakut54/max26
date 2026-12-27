import { test } from "node:test";
import assert from "node:assert/strict";
import { schedule, nextPassAt, countAfter, restorePublication, updateThresholds, type State } from "./scheduler.ts";
import { report } from "./history.ts";
import { continuous, prepend, reachedThreshold, accumulate, firstPublicationCount } from "./chat-history.ts";
import { canRecover, consecutiveFailures, workWindow } from "./recovery.ts";
import { migrate } from "./dual.ts";
import { prohibitsLinks } from "./pinned-rules.ts";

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

const rules = {
  sendIntervalSeconds: {min:60,max:180},
  messagesBetweenPublications: {min:25,max:30}
};
const initial = (): State => ({chats:[{id:"1",name:"A"},{id:"2",name:"A"}],history:{},cursor:0,nextAt:0});
test("restoring any chat preserves its threshold and does not duplicate history",()=>{
  const state=initial();
  restorePublication(state,"2","-1798125126244",{min:38,max:38});
  restorePublication(state,"2","-1798125126244",{min:30,max:30});
  assert.equal(state.history["2"].threshold,38);
  assert.equal(state.journal?.length,1);
  assert.equal(state.history["1"],undefined);
});
test("the pause uses the local completion time and preserves a longer send interval",()=>{
  const midnight=Date.parse("2026-12-27T00:00:00+07:00");
  const morning=midnight+6*3600000;
  assert.equal(nextPassAt(midnight-1),midnight-1+900000);
  assert.equal(nextPassAt(midnight),midnight+1800000);
  assert.equal(nextPassAt(morning-1),morning-1+1800000);
  assert.equal(nextPassAt(morning),morning+900000);
  assert.equal(nextPassAt(midnight,midnight+7200000),midnight+7200000);
});
test("separate chats, delay, iteration and cutoff", async () => {
  let now = 0;
  const times:number[] = [];
  const state = initial();
  await schedule(state,rules,{
    async prepare(_, prior) { return !prior; },
    async save() {},
    async send() { times.push(now); return "key"; }
  }, 2000000,{now:()=>now,wait:async ms=>{now+=ms},draw:min=>min});
  assert.deepEqual(times,[0,60000]);
  assert.equal(now,2000000);
  assert.equal(state.history["1"].threshold,25);
  assert.deepEqual(state.visits?.map(x=>x.pass),[1,1,2,2,3,3]);
});
test("lowering the range changes only out-of-range thresholds and keeps counts",()=>{
  const state=initial();
  state.history={"1":{key:"a",threshold:37},"2":{key:"b",threshold:30}};
  state.checks={"1":{reason:"threshold",at:200,count:28}};
  updateThresholds(state,rules.messagesBetweenPublications,()=>27);
  assert.equal(state.history["1"].threshold,27);
  assert.equal(state.history["2"].threshold,30);
  assert.deepEqual(state.checks["1"],{reason:"ready",at:200,count:28});
  updateThresholds(state,rules.messagesBetweenPublications,()=>25);
  assert.equal(state.history["1"].threshold,27);
});
test("only failures without progress count towards the recovery limit",()=>{
  const before=initial();
  const material={version:"one",text:"",mime:""};
  migrate(before,material,{...material,version:"two"});
  const after=structuredClone(before);
  assert.equal(consecutiveFailures(2,before,after),3);
  after.dual!.first.cursor++;
  assert.equal(consecutiveFailures(2,before,after),1);
  after.dual!.first.cursor=0;
  after.dual!.second.pass++;
  assert.equal(consecutiveFailures(2,before,after),1);
  after.dual!.second.pass--;
  after.journal=[{chatId:"1",at:100,key:"sent",threshold:25,source:"confirmed"}];
  assert.equal(consecutiveFailures(2,before,after),1);
});
test("recovery keeps the original cutoff and never retries an uncertain send",()=>{
  const now=Date.parse("2026-12-25T06:00:00+07:00");
  const end=Date.parse("2026-12-25T23:00:00+07:00");
  const state=initial();
  assert.deepEqual(workWindow(now,6,23),{start:now,end});
  assert.equal(workWindow(now-1,6,23).start,now);
  assert.equal(workWindow(end-1,6,23).end,end);
  assert.equal(workWindow(end,6,23).start,Date.parse("2026-12-26T06:00:00+07:00"));
  assert.throws(()=>workWindow(now,23,6));
  assert.equal(canRecover(state,end,now),true);
  assert.equal(canRecover(state,end,end),false);
  assert.equal(canRecover({...state,pending:"1"},end,now),false);
  assert.equal(canRecover({...state,run:{status:"stopped",end}},end,now),false);
  assert.equal(canRecover({...state,run:{status:"finished",end}},end,now),false);
});
test("incomplete history and duplicate rows",()=>{
  const rows = ["a","b","b","c"].map(key=>({key,incoming:true,advertisement:key==="c"}));
  assert.equal(countAfter(rows,"a"),1);
  assert.equal(countAfter(rows,"x"),undefined);
});

test("overlapping windows with renumbered rows count incoming messages once",()=>{
  const window = (start:number,offset:number)=>Array.from({length:24},(_,i)=>({
    key:String(start+i),index:offset+i,incoming:start+i>0,outgoing:start+i===0,
    advertisement:start+i===0||start+i===5,media:false,bold:0,minute:undefined
  }));
  const recent=window(24,70);
  const middle=prepend(window(12,0),recent)!;
  const merged=prepend(window(0,15),middle)!;
  assert.equal(countAfter(merged,"0"),46);
  assert.equal(prepend(window(0,0),recent),undefined);
  const broken=window(12,0);
  broken[5].index++;
  assert.equal(continuous(broken),false);
  assert.equal(prepend(broken,recent),undefined);
  const swapped=window(12,0);
  swapped[15].key="other";
  assert.equal(prepend(swapped,recent),undefined);
});
test("a busy chat stops after its verified threshold without finding the old post",()=>{
  const prior={key:"old",threshold:40};
  const rows=Array.from({length:1000},(_,i)=>({
    key:String(i),index:i,incoming:true,outgoing:false,advertisement:false,media:false,bold:0,minute:120000
  }));
  assert.equal(reachedThreshold(rows.slice(-39),prior,60001),false);
  assert.equal(reachedThreshold(rows.slice(-40),prior,60001),true);
  assert.equal(reachedThreshold(rows,prior,120000),false);
  assert.equal(reachedThreshold(rows,prior,null),false);
  rows[999].advertisement=true;
  assert.equal(reachedThreshold(rows.slice(-40),prior,60001),false);
  rows[999].outgoing=true;
  assert.equal(reachedThreshold(rows,prior,60001),false);
});
test("uncertain send cannot be repeated",async()=>{
  const state = initial();
  const adapter = {async prepare(){return true},async save(){},async send(){throw Error("unknown")}};
  await assert.rejects(schedule(state,rules,adapter,Date.now()+5000));
  assert.equal(state.pending,"1");
  await assert.rejects(schedule(state,rules,adapter,Date.now()+5000),/Unresolved/);
  assert.equal(report(state).chats[0].entries.length,0);
});

test("pause freezes remaining time and resume preserves the queue across restart",async()=>{
  let now=1000;
  const state=initial();
  state.nextAt=6000;
  let paused=true;
  const sent:number[]=[];
  const adapter={
    async pauseRequested(){return paused},
    async prepare(){return true},
    async send(){sent.push(now);return "first"},
    async save(){}
  };
  const clock={now:()=>now,wait:async(ms:number)=>{now+=ms},draw:(min:number)=>min};
  await schedule(state,rules,adapter,11000,clock);
  assert.equal(state.pausedAt,1000);
  assert.equal(state.cursor,0);
  assert.deepEqual(sent,[]);
  paused=false;
  const restored:State=JSON.parse(JSON.stringify(state));
  await schedule(restored,rules,adapter,17000,clock);
  assert.deepEqual(sent,[16000]);
  assert.equal(restored.cursor,1);
  assert.equal(restored.pausedAt,undefined);
});

test("pause during preparation prevents a new send and leaves the cursor unchanged",async()=>{
  let now=0,paused=false;
  const state=initial();
  await schedule(state,rules,{
    async pauseRequested(){return paused},
    async prepare(){paused=true;return true},
    async send(){assert.fail()},
    async save(){}
  },2000,{now:()=>now,wait:async ms=>{now+=ms},draw:min=>min});
  assert.equal(state.cursor,0);
  assert.equal(state.pending,undefined);
  assert.equal(state.visits?.length,0);
});

test("counter survives restart, overlapping rows and a missing anchor",()=>{
  const rows=(from:number,to:number)=>Array.from({length:to-from+1},(_,i)=>({
    key:String(from+i),index:i,incoming:true,outgoing:false,advertisement:false,media:false,bold:0,minute:undefined
  }));
  const prior:import("./scheduler.ts").Publication={key:"0",threshold:35};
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
