import { test } from "node:test";
import assert from "node:assert/strict";
import { migrate,queue,type Adapter } from "./dual.ts";
import { checkCounts } from "./dual-count.ts";
import { syncQueues,scheduleIndependent } from "./independent.ts";
import { validateCampaign } from "./catalog.ts";
import { destinations,type Catalog,type Mailing } from "./admin-model.ts";
import { approvedAfterCheck, maxUrl,rulesFor, sameRules, needsDailyCheck, applyVerification } from "./verify.ts";
import { stableValue, LoadingTimeout } from "./max-ready.ts";
import type { State } from "./scheduler.ts";

const rules={sendIntervalSeconds:{min:60,max:180},iterationIntervalMinutes:{min:30,max:60},
  messagesBetweenPublications:{min:25,max:25}};
function fixture(){
  let now=0;
  const clock={now:()=>now,wait:async(ms:number)=>{now+=ms},draw:(min:number)=>min};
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
test("each mailing runs on its own clock with one shared account floor",async()=>{
  const {sent,run,dual}=fixture();
  await run(7300000);
  assert.deepEqual(sent.filter(([id])=>id===2),[[2,60000],[2,7260000]]);
  assert.equal(sent.filter(([id])=>id===1).length,120);
  assert.equal(dual.second.nextAt,14460000);
  for(let i=1;i<sent.length;i++) assert.ok(sent[i][1]-sent[i-1][1]>=60000);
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
  assert.equal(dual.first.nextAt,300000);
  config.chats[0].disabled=true;
  config.revision++;
  await run(301000);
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
