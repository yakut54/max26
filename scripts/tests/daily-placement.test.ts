import { test } from "node:test";
import { editChat } from "../admin/chat-edit.ts";
import assert from "node:assert/strict";
import { placementBlock } from "../scheduler/queues.ts";
import { destinations } from "../admin/admin-model.ts";
import { needsDailyCheck, applyVerification } from "../max/chat-rules.ts";
import { fixture } from "./independent-fixture.ts";

test("a daily placement limit applies across all mailings",async()=>{
  const {config,run,sent,dual}=fixture();
  config.chats[0].check.description="Пост раз в сутки!";
  config.chats[0].check.at=1;
  await run(120000);
  assert.deepEqual(sent,[[1,0]]);
  assert.equal(dual.second.checks["/-1"].reason,"daily_limit");
});
test("daily chat setup selects campaigns but does not grant access before verification",()=>{
  const {config,item}=fixture();
  const chat=editChat(config,{name:"Новый чат",url:"https://max.ru/join/test",
    dailyWindow:{start:1140,end:1200},campaignIds:[item.id]});
  assert.ok(item.targets.includes(chat.id));
  assert.ok(!destinations(config,item).includes(chat.id));
  assert.equal(chat.check.status,"unknown");
  assert.throws(()=>editChat(config,{...chat,dailyWindow:{start:1200,end:1200},campaignIds:[item.id]}));
  assert.throws(()=>editChat(config,{...chat,campaignIds:[999]}));
  assert.deepEqual(chat.dailyWindow,{start:1140,end:1200});
});
test("editing a daily window retains approval and the individual pause",()=>{
  const {config,item}=fixture();
  const chat=config.chats[0];
  chat.manuallyApproved=true;
  item.muted=[chat.id];
  const updated=editChat(config,{...chat,dailyWindow:{start:600,end:660},campaignIds:[item.id]});
  assert.ok(updated.approved && updated.manuallyApproved);
  assert.deepEqual(item.muted,[chat.id]);
  assert.deepEqual(config.campaigns[1].targets,[]);
  const regular=editChat(config,{...updated,dailyWindow:null});
  assert.equal(regular.dailyWindow,undefined);
  assert.ok(regular.approved);
  assert.ok(item.targets.includes(chat.id));
});
test("a daily window prioritizes the chat and blocks a second campaign for 24 hours",async()=>{
  const {config,run,sent,state,dual}=fixture();
  config.chats[0].dailyWindow={start:421,end:480};
  await run(59000);
  assert.deepEqual(sent,[]);
  await run(125000);
  assert.deepEqual(sent,[[1,60000]]);
  assert.equal(placementBlock(config.chats[0],state,125000,2),"daily_limit");
  assert.equal(placementBlock(config.chats[0],state,86400000+60000,2),undefined);
  assert.equal(dual.second.history["/-1"],undefined);
  assert.equal(state.journal?.length,1);
});
test("each selected mailing has its own rolling limit in the same chat",async()=>{
  const {config,run,sent,state,clock,item}=fixture();
  const start=Date.parse("2026-12-30T19:00:00+07:00");
  await clock.wait(start);
  config.campaigns[1].id=3;
  config.campaigns[1].version="c";
  config.campaigns.push({...item,id:4,version:"d"});
  const chat=editChat(config,{...config.chats[0],campaignIds:[1,3,4],
    dailyWindow:{start:1140,end:1200,perCampaign:true}});
  await run(start+3600000);
  assert.deepEqual(sent,[[1,start],[3,start+60000],[4,start+120000]]);
  assert.equal(placementBlock(chat,state,start+86400000,1),undefined);
  assert.equal(placementBlock(chat,state,start+86400000,3),"daily_campaign_limit");
  assert.equal(placementBlock(chat,state,start+86400000+60000,3),undefined);
  assert.equal(placementBlock(chat,state,start+86400000+119999,4),"daily_campaign_limit");
  assert.equal(placementBlock(chat,state,start+86400000+120000,4),undefined);
  assert.equal(placementBlock(chat,state,start+86400000+3600000,1),"daily_window");
});
test("a daily placement can run before the next regular chat without moving its cursor",async()=>{
  const {config,run,sent,dual,item}=fixture();
  config.campaigns[1].status="archived";
  config.chats.push({...config.chats[0],id:"/-2",dailyWindow:{start:420,end:480}});
  item.targets.push("/-2");
  await run(1000);
  assert.deepEqual(sent,[[1,0]]);
  assert.equal(dual.first.history["/-2"].key,"1");
  assert.equal(dual.first.cursor,0);
});
test("daily rules are shared across visits and expire at Novosibirsk midnight",()=>{
  const check=fixture().config.chats[0].check;
  const midnight=Date.parse("2026-12-27T00:00:00+07:00");
  assert.ok(needsDailyCheck(check,midnight-1));
  check.at=midnight-3600000;
  assert.equal(needsDailyCheck(check,midnight-1),false);
  assert.ok(needsDailyCheck(check,midnight));
  check.at=midnight+6*3600000;
  assert.equal(needsDailyCheck(check,midnight+16*3600000),false);
});
test("daily refresh keeps approval for unchanged rules and records the new check time",()=>{
  const chat=fixture().config.chats[0];
  chat.check={...chat.check,status:"review",description:"Пост раз в сутки",incomplete:false};
  applyVerification(chat,{...chat.check,at:12345});
  assert.ok(chat.approved);
  assert.equal(chat.check.at,12345);
  applyVerification(chat,{...chat.check,at:23456,status:"restricted"});
  assert.equal(chat.approved,false);
});
