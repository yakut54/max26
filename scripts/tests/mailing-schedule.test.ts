import { test } from "node:test";
import assert from "node:assert/strict";
import { validateCampaign } from "../db/catalog.ts";
import { crossesMidnight, destinations, scheduleLabel, scheduleState, sendingAllowed, windowLabel } from "../admin/admin-model.ts";
import { fixture } from "./independent-fixture.ts";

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
