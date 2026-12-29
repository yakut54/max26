import { test } from "node:test";
import assert from "node:assert/strict";
import { fixture, rules } from "./independent-fixture.ts";
import { resolveReview, type ReviewRequest } from "../scheduler/mailing-review.ts";
import { checkCounts } from "../scheduler/dual-count.ts";

const chatId="/-1";
const attempt={chatId,campaign:1,at:120000};
const now=600000;
const draw=(min:number)=>min;

function waiting() {
  const {state,dual}=fixture();
  state.reviews={[chatId]:{...attempt,version:"a"}};
  dual.first.interval="1-3";
  dual.first.targets=[chatId];
  return {state,dual};
}

test("manual confirmation records one send and preserves other deadlines",()=>{
  const {state,dual}=waiting();
  dual.nextAt=now+60000;
  dual.first.nextAt=now+120000;
  const request:ReviewRequest={...attempt,choice:"published"};
  resolveReview(state,request,rules,now,draw);
  assert.equal(state.reviews?.[chatId],undefined);
  assert.equal(state.journal?.length,1);
  assert.equal(state.journal?.[0].at,attempt.at);
  assert.equal(dual.first.history[chatId].threshold,25);
  assert.equal(dual.shared[chatId].threshold,10);
  assert.equal(dual.first.nextAt,now+120000);
  assert.equal(dual.nextAt,now+60000);
  assert.throws(()=>resolveReview(state,request,rules,now,draw));
  const rows=[{key:"sent",incoming:false,outgoing:true,advertisement:true,minute:attempt.at},
    ...Array.from({length:9},(_,i)=>({key:String(i),incoming:true,outgoing:false,advertisement:false,minute:attempt.at+60000+i}))];
  const result=checkCounts(dual,chatId,1,rows,now,undefined,new Map([[state.journal![0].key,attempt.at]]));
  assert.equal(result.count,9);
  assert.equal(result.shared,9);
  assert.equal(result.reason,"threshold");
});

test("absence returns the chat to the queue without recording or sending a post",()=>{
  const {state,dual}=waiting();
  resolveReview(state,{...attempt,choice:"absent"},rules,now,draw);
  assert.equal(state.journal?.length,0);
  assert.equal(state.reviews?.[chatId],undefined);
  assert.equal(dual.first.nextAt,now+60000);
  assert.equal(dual.first.history[chatId],undefined);
});

test("a stale decision cannot resolve a newer attempt",()=>{
  const {state}=waiting();
  assert.throws(()=>resolveReview(state,{...attempt,at:0,choice:"absent"},rules,now,draw));
  assert.throws(()=>resolveReview(state,{...attempt,campaign:2,choice:"published"},rules,now,draw));
  assert.throws(()=>resolveReview(state,{...attempt,choice:"check"},rules,now,draw));
  assert.ok(state.reviews?.[chatId]);
});

test("a stopped scheduler can resolve its original pending send",()=>{
  const {state,dual}=waiting();
  delete state.reviews;
  state.pending=chatId;
  state.run={status:"stopped",end:now+100000};
  dual.pending=1;
  dual.first.checks[chatId]={reason:"ready",at:attempt.at};
  resolveReview(state,{...attempt,choice:"published"},rules,now,draw);
  assert.equal(state.pending,undefined);
  assert.equal(dual.pending,undefined);
  assert.equal(dual.first.pass,2);
  assert.equal(state.journal?.length,1);
});
