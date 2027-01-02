import { test } from "node:test";
import assert from "node:assert/strict";
import { fixture, rules } from "./independent-fixture.ts";
import { resolveReview, type ReviewRequest } from "../scheduler/mailing-review.ts";
import { checkCounts } from "../scheduler/dual-count.ts";
import { reviewRetry } from "../mailings/reconcile.ts";
import { readMailingReceipt } from "../mailings/receipt.ts";
import { chromium } from "playwright";

const chatId="/-1";
const attempt={chatId,campaign:1,at:120000};
const now=600000;
const draw=(min:number)=>min;

test("a failed check leaves a scheduled retry without another send",()=>{
  assert.deepEqual([1,2,3,4,5].map(n=>reviewRetry(now,n)-now),[15000,30000,60000,900000,900000]);
});

test("an older post appearing in the viewport cannot stop the other chats", async()=>{
  const {state,config,adapter,run,sent}=fixture();
  config.chats.push({...config.chats[0],id:"/-2",name:"two",url:"https://web.max.ru/-2"});
  for(const campaign of config.campaigns) campaign.targets.push("/-2");
  state.journal=[{chatId,key:"old",threshold:25,at:0,source:"confirmed",campaign:2}];
  const send=adapter.send;
  adapter.send=async(chat,id,allowed)=>chat.id===chatId?"old":send(chat,id,allowed);
  await run(61000);
  assert.equal(state.pending,undefined);
  assert.equal(state.reviews?.[chatId].campaign,1);
  assert.equal(sent.length,1);
  assert.equal(state.journal.filter(row=>row.chatId===chatId).length,1);
});

test("automatic review opens a placeholder and confirms only the new outgoing post", {
  skip: !process.env.MAX26_BROWSER_TEST,
}, async()=>{
  const browser=await chromium.launch(process.env.MAX26_BROWSER_TEST==="chrome"?{channel:"chrome"}:{});
  try {
    const context=await browser.newContext();
    const start=Date.now()-20000;
    const row=(at:number)=>`<div data-window-chat-key="-${at}">
      <div data-bubbles-variant="outgoing"><div data-message-markup><b>Новая публикация</b></div>
      <button class="tile"><span class="image-placeholder">Фото</span></button></div></div>`;
    const body=`<main>${row(start-3000)}${row(start+1000)}</main><script>
      document.querySelectorAll('.tile').forEach(tile=>tile.onclick=()=>{
        const image=document.createElement('img');
        image.src=document.createElement('canvas').toDataURL();
        tile.replaceChildren(image);
      });
    </script>`;
    await context.route("**/*",route=>route.fulfill({body,contentType:"text/html; charset=utf-8"}));
    const receipt=await readMailingReceipt(context,chatId,{text:"Новая публикация",bold:1},start);
    assert.deepEqual(receipt,{at:start+1000,key:"-"+(start+1000)});
    assert.equal(context.pages().length,0);
  } finally { await browser.close(); }
});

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
