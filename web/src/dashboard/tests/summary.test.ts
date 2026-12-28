import { test } from "node:test";
import assert from "node:assert/strict";
import { campaignStats, frozenInterval, remainingMessages } from "../shared/summary.ts";
import { checkFor } from "../shared/campaigns.ts";
import { needsReview } from "../shared/control.ts";
import type { Report } from "../shared/report.ts";

const at=(iso:string)=>Date.parse(iso);
const now=at("2026-12-25T09:00:00+07:00");
const report:Report={
  cursor:0,completedPasses:4,pass:5,current:"A",nextAt:at("2026-12-25T09:18:04+07:00"),
  run:{status:"running",end:at("2026-12-25T23:00:00+07:00")},
  chats:[
    {id:"1",name:"A",threshold:25,entries:[
      {at:at("2026-12-24T22:00:00+07:00"),source:"snapshot",threshold:25},
      {at:at("2026-12-25T07:37:32+07:00"),source:"confirmed",threshold:25}],
      check:{at:1,reason:"confirmed"}},
    {id:"2",name:"B",threshold:25,entries:[{at:at("2026-12-24T22:54:28+07:00"),source:"snapshot",threshold:25}],
      check:{at:2,reason:"threshold",count:3,gap:"missing"}},
    {id:"3",name:"C",threshold:25,entries:[],check:{at:3,reason:"ready",count:25}}
  ]
};

test("monitoring uses the campaign check and the shared threshold",()=>{
  const check=checkFor(report,report.chats[1],1);
  assert.equal(check?.gap,"missing");
  assert.equal(remainingMessages(check?.count,10),22);
  assert.equal(remainingMessages(25,7),3);
  assert.equal(remainingMessages(25,10),0);
});

test("a pending chat needs review when the worker stopped",()=>{
  assert.equal(needsReview({...report,pending:"2",workerOnline:false}),true);
  assert.equal(needsReview(report),false);
});

test("a global pause freezes the remaining interval",()=>{
  const pausedAt=at("2026-12-25T09:10:00+07:00");
  assert.equal(frozenInterval(report.nextAt),null);
  assert.equal(frozenInterval(report.nextAt,pausedAt),484000);
  assert.equal(frozenInterval(report.nextAt,pausedAt+600000),0);
});

test("today's totals count distinct chats per campaign in Novosibirsk time",()=>{
  assert.deepEqual(campaignStats(report,1,now),{sent:1,chats:1});
  const entries=report.chats[0].entries;
  const repeat={...entries[1],at:now};
  const updated={...report,chats:[{...report.chats[0],entries:[...entries,repeat,{...repeat,campaign:2}]}]};
  assert.deepEqual(campaignStats(updated,1,now),{sent:2,chats:1});
  assert.deepEqual(campaignStats(updated,2,now),{sent:1,chats:1});
  assert.equal(campaignStats(report,1,at("2026-12-26T09:00:00+07:00")).sent,0);
});
