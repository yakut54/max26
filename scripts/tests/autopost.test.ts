import { test } from "node:test";
import assert from "node:assert/strict";
import { autoTiming, autoProgress, completedPositions, alternatives, dayStart, cycleInterval, validatePeriodHours, type AutoEntry } from "../autopost/autopost-model.ts";
import { time, config } from "./autopost-fixture.ts";
import { restorePlans } from "../autopost/legacy-plans.ts";

const entry=(slot:number|null,at:number):AutoEntry=>({
  id:1,slot,kind:slot===null?"greeting":"listing",at,plannedAt:at,state:"confirmed",
  source:"test",content:"",photoCount:0,fingerprint:"test"
});

test("legacy plans require a matching publication number and original cycle size",()=>{
  const old:AutoEntry={...entry(2, time("21:15:03")),id:249,kind:"image",cycleSize:10};
  const other:AutoEntry={...old,id:250};
  const changed:AutoEntry={...old,id:251,plannedKind:"image"};
  restorePlans([old,other,changed],[
    "Позиция 3 из 10 · Объявление · Публикация №249",
    "Позиция 3 из 21 · Объявление · Публикация №250",
    "Позиция 3 из 10 · Объявление · Публикация №251",
  ]);
  assert.equal(old.plannedKind,"listing");
  assert.equal(other.plannedKind,undefined);
  assert.equal(changed.plannedKind,"image");
});

test("previews use only confirmed entries from the current cycle",()=>{
  const history: AutoEntry[] = [
    {...entry(2, 7), state:"pending"},
    {...entry(1, 6), kind:"image"},
    entry(null, 5),
    {...entry(0, 4), state:"cancelled"},
    entry(0, 3),
    entry(2, 2),
    entry(1, 1),
    entry(0, 0),
  ];
  const completed = completedPositions(history, autoProgress(history, 3).slot);
  assert.deepEqual([...completed.keys()], [1, 0]);
  assert.equal(completed.get(1), history[1]);
  assert.equal(completed.get(0), history[4]);
  assert.equal(completedPositions(history.slice(5), 0).size, 0);
  assert.equal(completedPositions(history.slice(0, 4).concat(history.slice(5)), 2).has(0), false);
});

test("do not start an ordinary post in the last minute of the window",()=>{
  const auto={...config,start:360,end:1380};
  const progress={...autoProgress([]),bannerDay:dayStart(time("22:59:56"))};
  const result=autoTiming(auto,progress,time("22:59:56"),0);
  assert.equal(result.due,false);
  assert.equal(result.nextAt,time("06:00:00")+86400000);
});

test("two complete cycles keep the position and delay after restart",()=>{
  const history:AutoEntry[]=[];
  let now=time("10:00:00");
  for(let i=0;i<20;i++){
    const progress=autoProgress(history);
    assert.equal(progress.slot,i%10);
    const timing=autoTiming(config,progress,now,0);
    assert.equal(timing.due,true);
    assert.equal(timing.kind,config.cycle[i%10]);
    history.unshift(entry(progress.slot,now));
    assert.equal(autoTiming(config,autoProgress(history),now+359999,0).due,false);
    now+=360000;
  }
  assert.equal(autoProgress(history).slot,0);
});

test("the greeting reserves the last minute and runs outside the daily window",()=>{
  const restricted={...config,start:600,end:1200};
  const before=autoProgress([entry(4,time("07:58:00"))]);
  const reserved=autoTiming(restricted,before,time("08:01:00"),0);
  assert.equal(reserved.reserved,true);
  assert.equal(reserved.due,false);
  const greeting=autoTiming(restricted,before,time("08:02:00"),0);
  assert.equal(greeting.kind,"greeting");
  assert.equal(greeting.due,true);
  const next=autoProgress([entry(null,time("08:02:04")),entry(4,time("07:58:00"))]);
  assert.equal(next.slot,5);
  assert.equal(autoTiming(restricted,next,time("08:02:10"),0).due,false);
  assert.equal(autoTiming(restricted,next,time("08:02:10"),0).nextAt,time("10:00:00"));
  assert.equal(autoTiming({...config,status:"paused"},before,time("08:02:00"),0).due,false);
  assert.equal(autoTiming(config,before,time("08:02:00"),time("08:02:24")).due,false);
  assert.equal(autoTiming(config,before,time("08:02:24"),time("08:02:24")).due,true);
});

test("the daily banner runs independently at 14:02 and never advances the cycle",()=>{
  const restricted={...config,start:600,end:720};
  const history=[entry(3,time("11:58:00")),entry(null,time("08:02:00"))];
  const before=autoProgress(history);
  assert.equal(autoTiming(restricted,before,time("14:01:00"),0).reserved,true);
  const timing=autoTiming(restricted,before,time("14:02:00"),0);
  assert.equal(timing.kind,"banner");
  assert.equal(timing.due,true);
  assert.equal(autoTiming({...restricted,status:"paused"},before,time("14:02:00"),0).due,false);
  assert.equal(autoTiming(restricted,before,time("14:02:00"),time("14:02:20")).due,false);
  const sent=autoProgress([{...entry(null,time("14:02:10")),kind:"banner"},...history]);
  assert.equal(sent.slot,before.slot);
  assert.equal(sent.nextAt,before.nextAt);
  assert.equal(autoTiming(config,sent,time("14:03:10"),0).kind,config.cycle[before.slot]);
  assert.equal(autoTiming(config,sent,time("14:03:10"),0).banner,time("14:02:00")+86400000);
  assert.equal(autoTiming({...config,bannerEnabledAt:time("19:00:00")},before,time("19:01:00"),0).kind,"listing");
  assert.equal(autoTiming(config,before,time("14:08:00"),0).kind,"banner");
});

test("an uncertain send blocks retries and cancelled entries do not advance the cycle",()=>{
  const history=[{...entry(1,time("10:10:00")),state:"pending" as const},entry(0,time("10:04:00"))];
  const progress=autoProgress(history);
  assert.equal(autoTiming(config,progress,time("11:00:00"),0).due,false);
  assert.equal(autoProgress([{...history[0],state:"cancelled"},history[1]]).slot,1);
  assert.equal(autoProgress([{...history[0],state:"confirmed"},history[1]]).slot,2);
});

test("daily limits change at local midnight and fallback keeps the scheduled position",()=>{
  assert.equal(dayStart(time("00:00:00"))-dayStart(time("00:00:00")-1),86400000);
  assert.deepEqual(alternatives("listing"),["listing"]);
  assert.deepEqual(alternatives("listing","image"),["listing","image"]);
  assert.deepEqual(alternatives("listing","link"),["listing","link"]);
  assert.deepEqual(alternatives("image"),["image","listing","link"]);
  assert.deepEqual(alternatives("link"),["link","listing","image"]);
  assert.equal(autoProgress([{...entry(3,time("10:00:00")),kind:"image"}]).slot,4);
});

test("the cycle uses its period after restart and ignores fixed daily posts",()=>{
  const sent=time("10:00:00");
  for(const [length,hours,interval] of [[7,2,1028572],[17,3,635295],[1,5,18000000]]){
    const history=[entry(null,sent+60000),entry(length-1,sent)];
    const progress=autoProgress(history,length,hours);
    assert.equal(progress.slot,0);
    assert.equal(progress.nextAt,sent+interval);
    assert.equal(cycleInterval(length,hours),interval);
    const settings={...config,periodHours:hours,cycle:Array(length).fill("listing"),banner:undefined};
    assert.equal(autoTiming(settings,progress,sent+interval-1,0).due,false);
    assert.equal(autoTiming(settings,progress,sent+interval,0).due,true);
  }
  assert.equal(autoProgress([entry(0,sent)],7).nextAt,sent+cycleInterval(7,1));
});

test("seven posts in three hours keep the same spacing when the order repeats",()=>{
  const settings={...config,cycle:config.cycle.slice(0,7),periodHours:3,banner:undefined};
  const history:AutoEntry[]=[];
  const spacing=1542858;
  let now=time("10:00:00");
  for(let index=0;index<21;index++){
    const progress=autoProgress(history,settings.cycle.length,settings.periodHours);
    assert.equal(progress.slot,index%7);
    assert.equal(autoTiming(settings,progress,now,0).due,true);
    history.unshift(entry(progress.slot,now));
    now+=spacing;
    const next=autoProgress(history,settings.cycle.length,settings.periodHours);
    assert.equal(next.nextAt,now);
    assert.equal(autoTiming(settings,next,now-1,0).due,false);
  }
});

test("only whole periods of one to five hours are valid",()=>{
  for(const value of [1,2,3,4,5]) assert.equal(validatePeriodHours(value),value);
  for(const value of [0,6,1.5,NaN,Infinity]) assert.throws(()=>validatePeriodHours(value));
});

test("resizing a running cycle uses the new cadence and preserves pending receipts",()=>{
  const sent=time("10:00:00");
  const history=[{...entry(8,sent),cycleSize:10}];
  assert.equal(autoProgress(history,6).slot,0);
  assert.equal(autoProgress(history,6).nextAt,sent+600000);
  assert.equal(autoProgress(history,20).slot,9);
  assert.equal(autoProgress(history,20).nextAt,sent+180000);
  assert.equal(autoProgress([entry(19,sent)],20).slot,0);
  assert.equal(autoProgress([entry(null,sent),...history],1).nextAt,sent+3600000);
  const pending={...entry(9,sent),state:"pending" as const};
  assert.equal(autoProgress([pending,...history],1).pending,pending);
});
