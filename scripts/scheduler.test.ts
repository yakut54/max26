import { test } from "node:test";
import assert from "node:assert/strict";
import { schedule, countAfter, type State } from "./scheduler.ts";
import { report } from "./history.ts";
import { continuous, prepend } from "./chat-history.ts";
import { canRecover, workWindow } from "./recovery.ts";
import { prohibitsLinks } from "./pinned-rules.ts";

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
  iterationIntervalMinutes: {min:30,max:60},
  messagesBetweenPublications: {min:30,max:40}
};
const initial = (): State => ({chats:[{id:"1",name:"A"},{id:"2",name:"A"}],history:{},cursor:0,nextAt:0});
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
  assert.equal(state.history["1"].threshold,30);
  assert.deepEqual(state.visits?.map(x=>x.pass),[1,1,2,2]);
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
    advertisement:start+i===0||start+i===5,media:false,bold:0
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
test("uncertain send cannot be repeated",async()=>{
  const state = initial();
  const adapter = {async prepare(){return true},async save(){},async send(){throw Error("unknown")}};
  await assert.rejects(schedule(state,rules,adapter,Date.now()+5000));
  assert.equal(state.pending,"1");
  await assert.rejects(schedule(state,rules,adapter,Date.now()+5000),/Unresolved/);
  assert.equal(report(state).chats[0].entries.length,0);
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
