import { test } from "node:test";
import assert from "node:assert/strict";
import { schedule, cutoff, countAfter, type State } from "./scheduler.ts";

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
  assert.equal(cutoff(Date.parse("2026-12-24T22:00:00+07:00")),Date.parse("2026-12-25T04:00:00+07:00"));
});
test("incomplete history and duplicate rows",()=>{
  const rows = ["a","b","b","c"].map(key=>({key,incoming:true,advertisement:key==="c"}));
  assert.equal(countAfter(rows,"a"),1);
  assert.equal(countAfter(rows,"x"),undefined);
});
test("uncertain send cannot be repeated",async()=>{
  const state = initial();
  const adapter = {async prepare(){return true},async save(){},async send(){throw Error("unknown")}};
  await assert.rejects(schedule(state,rules,adapter,Date.now()+5000));
  assert.equal(state.pending,"1");
  await assert.rejects(schedule(state,rules,adapter,Date.now()+5000),/Unresolved/);
});
