import { test } from "node:test";
import { editChat } from "./admin.ts";
import assert from "node:assert/strict";
import { migrate,queue,type Adapter } from "./dual.ts";
import { checkCounts } from "./dual-count.ts";
import { syncQueues,scheduleIndependent,placementBlock } from "./independent.ts";
import { initialAutopost } from "./autopost-model.ts";
import { deleteArchivedCampaign, validateCampaign } from "./catalog.ts";
import { nextCampaignId } from "./admin-model.ts";
import { changedHistory } from "./chat-history.ts";
import {crossesMidnight,destinations,scheduleLabel,scheduleState,sendingAllowed,windowLabel,type Catalog,type Mailing} from "./admin-model.ts";
import { approvedAfterCheck, maxUrl,rulesFor, sameRules, needsDailyCheck, applyVerification } from "./verify.ts";
import { stableValue, LoadingTimeout } from "./max-ready.ts";
import type { State } from "./scheduler.ts";

const rules={sendIntervalSeconds:{min:60,max:180},
  messagesBetweenPublications:{min:25,max:25}};
function fixture(){
  let now=0;
  const clock:{now:()=>number;wait:(ms:number,idle?:boolean)=>Promise<void>;draw:(min:number)=>number}={now:()=>now,wait:async(ms:number)=>{now+=ms},draw:(min:number)=>min}
  const item:Mailing={id:1,name:"one",text:"test",version:"a",min:1,max:3,targets:["/-1"],muted:[],status:"active"};
  const config:Catalog={account:"Y",revision:1,campaigns:[item,{...item,id:2,name:"two",version:"b",min:120,max:120}],
    chats:[{name:"one",id:"/-1",url:"https://web.max.ru/-1",approved:true,disabled:false,archived:false,
      check:{at:0,status:"existing",reason:"",description:"",pins:[],incomplete:true}}]};
  const state:State={chats:[],cursor:0,nextAt:0,history:{}};
  const dual=migrate(state,{...item,mime:"image/jpeg"},{...config.campaigns[1],mime:"image/jpeg"});
  const sent:number[][]=[];
  const adapter:Adapter={
    paused:async()=>false,save:async()=>{},
    prepare:async()=>({reason:"ready",count:25,shared:10}),
    send:async(_,id)=>{sent.push([id,now]);return String(sent.length)}
  };
  const run=(end:number)=>scheduleIndependent(state,rules,adapter,end,clock,async()=>config);
  return {dual,state,config,item,clock,adapter,sent,run};
}
test("a changed last message and a gap in the feed are distinct",()=>{
  const row=(index:number)=>({key:String(index),index,incoming:true,outgoing:false,advertisement:false,media:false,bold:0,minute:0});
  const start=[row(1),row(2)];
  assert.equal(changedHistory(start,start),undefined);
  assert.equal(changedHistory(start,[row(2),row(3)]),"feed_changed");
  assert.equal(changedHistory(start,[row(1),row(3)]),"incomplete");
});
test("a changed feed is checked once more in the same chat before sending",async()=>{
  const {adapter,config,run,sent,state}=fixture();
  config.campaigns[1].status="archived";
  let checks=0;
  adapter.prepare=async()=>({reason:++checks===1?"feed_changed":"ready",count:25,shared:10});
  await run(5000);
  assert.deepEqual(sent,[[1,2000]]);
  assert.deepEqual(state.visits?.map(v=>[v.reason,v.retry]),[["feed_changed",true],["ready",false]]);
});
test("two incomplete reads skip the chat without sending",async()=>{
  const {adapter,config,run,sent,state}=fixture();
  config.campaigns[1].status="archived";
  adapter.prepare=async()=>({reason:"incomplete",count:25,shared:10,gap:"unavailable"});
  await run(5000);
  assert.deepEqual(sent,[]);
  assert.equal(state.visits?.length,2);
  assert.equal(state.visits?.at(-1)?.retry,false);
});
test("deleting a mailing cannot reuse its number or delete an active mailing",async()=>{
  const {config}=fixture();
  await assert.rejects(()=>deleteArchivedCampaign(config,1),/архива/);
  assert.equal(nextCampaignId({...config,campaigns:[],lastCampaignId:7}),8);
});
test("each mailing runs on its own clock with one shared account floor",async()=>{
  const {sent,run,dual}=fixture();
  await run(7300000);
  assert.deepEqual(sent.filter(([id])=>id===2),[[2,60000],[2,7260000]]);
  assert.equal(sent.filter(([id])=>id===1).length,9);
  assert.equal(dual.second.nextAt,14460000);
  for(let i=1;i<sent.length;i++) assert.ok(sent[i][1]-sent[i-1][1]>=60000);
});
test("the account chooses autoposting before a mailing, and global pause stops both",async()=>{
  const {adapter,config,run,dual,sent}=fixture();
  config.autopost={...initialAutopost(),status:"active"};
  let blocked=true;
  let posted=false;
  adapter.pausedAll=async()=>blocked;
  adapter.autopost=async(_,now)=>{
    if(posted) return false;
    posted=true;
    dual.nextAt=now+60000;
    return true;
  };
  await run(1000);
  assert.equal(posted,false);
  assert.deepEqual(sent,[]);
  blocked=false;
  await run(61001);
  assert.equal(posted,true);
  assert.deepEqual(sent,[[1,61000]]);
});
test("pause, restart and interval edits preserve history and deadlines",async()=>{
  const {adapter,dual,run,config,sent}=fixture();
  adapter.paused=async id=>id===1;
  await run(5000);
  assert.deepEqual(sent,[[2,0]]);
  assert.equal(dual.second.nextAt,7200000);
  config.campaigns[1].min=config.campaigns[1].max=60;
  config.revision++;
  adapter.paused=async()=>false;
  await run(62000);
  assert.deepEqual(sent,[[2,0],[1,60000]]);
  assert.equal(dual.second.nextAt,3600000);
  assert.equal(dual.second.history["/-1"].key,"1");
});
test("empty passes wait independently, disabled and archived targets are skipped",async()=>{
  const {adapter,config,run,dual,sent}=fixture();
  adapter.prepare=async(_,id)=>id===1?{reason:"threshold",count:2}:{reason:"ready",count:25,shared:10};
  await run(5000);
  assert.deepEqual(sent,[[2,0]]);
  assert.equal(dual.first.nextAt,900000);
  config.chats[0].disabled=true;
  config.revision++;
  await run(901000);
  assert.deepEqual(dual.first.targets,[]);
  assert.equal(dual.first.pass,2);
});
test("third campaign shares the 10 gap without counting other campaigns as incoming",()=>{
  const {state,clock,config,item,dual}=fixture();
  config.campaigns.push({...item,id:3});
  syncQueues(state,config,clock);
  const row=(key:string,own=false)=>({key,incoming:!own,outgoing:own,advertisement:own});
  const rows=Array.from({length:25},(_,i)=>row(String(i)));
  rows.splice(16,0,row("own",true));
  dual.shared["/-1"]={key:"own",threshold:10};
  assert.equal(checkCounts(dual,"/-1",3,rows,1).reason,"shared");
  assert.equal(queue(dual,3).checks["/-1"].count,25);
  assert.equal(checkCounts(dual,"/-1",3,[...rows,row("26")],2).reason,"ready");
});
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
  assert.equal(placementBlock(config.chats[0],state,125000),"daily_limit");
  assert.equal(placementBlock(config.chats[0],state,86400000+60000),undefined);
  assert.equal(dual.second.history["/-1"],undefined);
  assert.equal(state.journal?.length,1);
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
test("a daily sending time may cross midnight and stops exactly at its end",async()=>{
  const {sent,run,item,clock,adapter}=fixture();
  // 23:00–02:00 by Novosibirsk time. The fixture clock starts at 07:00, so 16 hours later it is 23:00.
  item.start=1380; item.end=120;
  adapter.paused=async id=>id===2;
  const idles:boolean[]=[];
  const wait=clock.wait;
  clock.wait=async(ms,idle)=>{ idles.push(!!idle); await wait(ms); };
  assert.equal(await run(57599000),undefined);
  assert.equal(sent.length,0,"nothing is sent before 23:00");
  assert.ok(idles.length>0&&idles.every(Boolean),"an idle wait leaves the page alone");
  idles.length=0;
  await run(68402000);
  const own=sent.filter(([id])=>id===1).map(([,at])=>at);
  assert.equal(own[0],57600000);
  assert.equal(own.at(-1),66600000);
  assert.equal(own.length,8);
  assert.ok(own.some(at=>at>=61200000),"the sending continues after the midnight");
  assert.ok(idles.includes(false),"an active campaign keeps the page checks");
  assert.equal(idles.at(-1),true,"the wait is idle again after 02:00");
});
test("a campaign sends only inside its lifetime",async()=>{
  const {sent,run,item,adapter}=fixture();
  // 08:00–09:00 of the fixture day: one and two hours after its start.
  item.startsAt=3600000; item.endsAt=7200000;
  adapter.paused=async id=>id===2;
  await run(10000000);
  const own=sent.filter(([id])=>id===1).map(([,at])=>at);
  assert.equal(own[0],3600000);
  assert.equal(own.at(-1),6300000);
  assert.equal(own.length,4);
});
test("an old process restarts itself only while no campaign is active",async()=>{
  const idle=fixture();
  // 06:50–07:00 is already closed at the fixture start (07:00) and opens again only the next day.
  idle.item.start=410; idle.item.end=420;
  idle.adapter.paused=async id=>id===2;
  // One call is one process: its age counts from the call start, here from 07:00 of the fixture day.
  assert.equal(await idle.run(72001000),"restart");
  assert.deepEqual(idle.sent,[],"an idle process sends nothing before its restart");
  assert.equal(idle.state.run,undefined,"the restart leaves the run to the next process");
  const busy=fixture();
  busy.item.start=0; busy.item.end=0;
  const result=await busy.run(72002000);
  assert.equal(result,undefined,"an active campaign keeps the process");
  assert.ok(busy.sent.length>70);
});
test("daily sending time: midnight, whole day, labels and next opening",()=>{
  const {item}=fixture();
  const at=(text:string)=>Date.parse("2026-12-27T"+text+":00+07:00");
  item.start=0; item.end=0;
  assert.ok(sendingAllowed(item,at("03:30")));
  assert.equal(windowLabel(item),"круглосуточно");
  assert.equal(crossesMidnight(item),false);
  const night={...item,start:360,end:120};
  assert.equal(windowLabel(night),"06:00–02:00");
  assert.equal(crossesMidnight(night),true);
  assert.ok(sendingAllowed(night,at("01:59")));
  assert.equal(sendingAllowed(night,at("02:00")),false);
  assert.ok(sendingAllowed(night,at("23:30")));
  assert.deepEqual(scheduleState(night,at("03:00")),{open:false,reason:"outside_window",next:at("06:00")});
  assert.deepEqual(scheduleState(night,at("23:00")),{open:true});
  assert.equal(crossesMidnight({...item,start:360,end:1380}),false);
  const dated={...night,startsAt:at("08:00"),endsAt:at("09:00")};
  assert.deepEqual(scheduleState(dated,at("07:00")),{open:false,reason:"not_started",next:at("08:00")});
  assert.equal(scheduleState(dated,at("08:30")).open,true);
  assert.deepEqual(scheduleState(dated,at("09:00")),{open:false,reason:"expired"});
  assert.equal(scheduleLabel(dated),"ежедневно 06:00–02:00 · с 27.12.2026 · до 27.12.2026");
});
test("schedule validation rejects broken values",()=>{
  const {item,config}=fixture();
  for(const patch of [{start:-1,end:600},{start:600,end:1440},{start:600},{start:1.5,end:600},
    {startsAt:5,endsAt:5},{startsAt:10,endsAt:5},{startsAt:1.5},{endsAt:-1}]){
    assert.throws(()=>validateCampaign({...item,...patch},config));
  }
  validateCampaign({...item,start:1380,end:120,startsAt:1,endsAt:2},config);
  validateCampaign({...item,start:0,end:0},config);
  validateCampaign(item,config);
});
test("invalid ranges, duplicate targets and unavailable active mailings fail validation",()=>{
  const {item,config}=fixture();
  for(const patch of [{min:0},{min:4},{max:10081},{min:1.5},{targets:["/-1","/-1"]},{targets:["/-2"]},{muted:["/-1"]}]){
    assert.throws(()=>validateCampaign({...item,...patch},config));
  }
  item.muted=["/-1"];
  assert.deepEqual(destinations(config,item),[]);
  validateCampaign({...item,status:"draft"},config);
});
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
  const result=await stableValue(async()=>samples[Math.min(reads++,3)],30,2000);
  assert.equal(result,"complete");
  await assert.rejects(stableValue(async()=>undefined,30,100),LoadingTimeout);
});
