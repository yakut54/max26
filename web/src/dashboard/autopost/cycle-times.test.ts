import { test } from "node:test";
import assert from "node:assert/strict";
import { cycleInterval, type AutoEntry, type AutoProgress } from "../../../../scripts/autopost/autopost-model.ts";
import { cycleTimeFor, type CycleTimeContext } from "./cycle-times.ts";

const now=Date.parse("2027-01-01T07:30:00+07:00");
const pending:AutoEntry={id:1,kind:"listing",slot:2,plannedAt:now,at:now,state:"pending",
  source:"",fingerprint:"",content:"",photoCount:0};
const progress=(patch:Partial<AutoProgress>={}):AutoProgress=>({slot:2,nextAt:now+30000,...patch});
const context=(patch:Partial<CycleTimeContext>={}):CycleTimeContext=>({
  timing:{kind:"listing",nextAt:now+30000},
  progress:progress(),
  now,
  periodHours:3,
  length:21,
  enabled:true,
  scheduleOpen:true,
  ...patch,
});

test("estimates the next post and queued positions by cycle interval",()=>{
  const input=context();
  const interval=cycleInterval(21,3);
  assert.deepEqual(cycleTimeFor(input,2,2),{kind:"estimate",at:now+30000});
  assert.deepEqual(cycleTimeFor(input,3,2),{kind:"estimate",at:now+30000+interval});
  assert.deepEqual(cycleTimeFor(input,4,2),{kind:"estimate",at:now+30000+interval*2});
});

test("a fixed post delays the current cycle position by the account interval",()=>{
  const input=context({timing:{kind:"banner",nextAt:now+30000}});
  assert.deepEqual(cycleTimeFor(input,2,2),{kind:"estimate",at:now+90000});
  assert.deepEqual(cycleTimeFor(input,3,2),{kind:"estimate",at:now+90000+cycleInterval(21,3)});
});

test("waiting for a listing shows the next search and hides queued times",()=>{
  const input=context({progress:progress({waitingForListing:true})});
  assert.deepEqual(cycleTimeFor(input,2,2),{kind:"search",at:now+30000});
  assert.deepEqual(cycleTimeFor(input,3,2),{kind:"unknown"});
});

test("unknown times are shown for disabled, closed, pending, passed and infinite states",()=>{
  assert.deepEqual(cycleTimeFor(context({enabled:false}),2,2),{kind:"unknown"});
  assert.deepEqual(cycleTimeFor(context({scheduleOpen:false}),2,2),{kind:"unknown"});
  assert.deepEqual(cycleTimeFor(context({progress:progress({pending})}),2,2),{kind:"unknown"});
  assert.deepEqual(cycleTimeFor(context({timing:{kind:"listing",nextAt:Infinity}}),2,2),{kind:"unknown"});
  assert.deepEqual(cycleTimeFor(context(),1,2),{kind:"unknown"});
  assert.deepEqual(cycleTimeFor(context({length:0}),2,2),{kind:"unknown"});
});
