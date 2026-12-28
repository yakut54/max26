import { test } from "node:test";
import assert from "node:assert/strict";
import { approvedAfterCheck, maxUrl, rulesFor, sameRules } from "../max/chat-rules.ts";
import { waitForDom, LoadingTimeout } from "../max/dom-events.ts";
import { domFixture } from "./dom-fixture.ts";
import { fixture } from "./independent-fixture.ts";

test("only MAX links, explicit permissions and unchanged user-approved rules pass",()=>{
  for(const url of ["http://max.ru/test","https://max.ru.evil/test","https://max.ru@example.org/test","https://web.max.ru/1"]){
    assert.throws(()=>maxUrl(url));
  }
  assert.equal(maxUrl("https://web.max.ru/-123?x"),"https://web.max.ru/-123");
  assert.equal(rulesFor("Реклама запрещена",[],false),"restricted");
  assert.equal(rulesFor("",["Ссылки нельзя"],false),"restricted");
  assert.equal(rulesFor("Реклама разрешена",["Ссылки разрешены"],false),"ready");
  assert.equal(rulesFor("Реклама разрешена",["Ссылки разрешены"],true),"review");
  const chat=fixture().config.chats[0];
  const check={...chat.check,status:"review" as const,incomplete:false};
  assert.equal(approvedAfterCheck(chat,{...check,description:"Только с разрешения"}),false);
  assert.equal(approvedAfterCheck(chat,check),true);
  chat.check=check;
  assert.ok(sameRules({...check,description:"One   two"},{...check,description:"One two"}));
  assert.equal(sameRules({...check,pins:["First"]},check),false);
  assert.equal(approvedAfterCheck(chat,{...check,pins:["Новое правило"]}),false);
});
test("manual approval survives incomplete previews and formatting but respects new restrictions",()=>{
  const chat=fixture().config.chats[0];
  chat.manuallyApproved=true;
  chat.check={...chat.check,status:"review",description:"Один  текст",pins:["Фото"],incomplete:false};
  assert.ok(approvedAfterCheck(chat,{...chat.check,description:"Один\nтекст",pins:[],incomplete:true}));
  assert.equal(approvedAfterCheck(chat,{...chat.check,status:"denied"}),false);
  assert.equal(approvedAfterCheck(chat,{...chat.check,status:"restricted"}),false);
  assert.equal(approvedAfterCheck(chat,{...chat.check,pins:["Только с разрешения"]}),false);
});
test("loading must settle before a decision and a timeout cannot count as success",async()=>{
  const samples=[undefined,"partial","complete","complete"];
  let reads=0;
  const dom=domFixture();
  const result=await waitForDom(dom.root,async()=>{
    if(reads<2) dom.mutate();
    return samples[Math.min(reads++,3)];
  },{quiet:30,timeout:2000});
  assert.equal(result,"complete");
  await assert.rejects(waitForDom(dom.root,async()=>undefined,{quiet:30,timeout:100}),LoadingTimeout);
});
