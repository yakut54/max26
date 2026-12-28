import { test } from "node:test";
import assert from "node:assert/strict";
import { migrate } from "../scheduler/dual.ts";
import { checkCounts, enoughHistory } from "../scheduler/dual-count.ts";
import { report } from "../history.ts";
import type { State } from "../scheduler/scheduler.ts";
import { first, second, state } from "./dual-fixture.ts";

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
