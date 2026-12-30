import { test } from "node:test";
import assert from "node:assert/strict";
import { deliver } from "../autopost/delivery.ts";
import { nextReview, reviewDue, type StoredEntry } from "../autopost/autopost-store.ts";
import { findReceipt } from "../autopost/review.ts";
import { autoProgress, autoTiming, completedPositions } from "../autopost/autopost-model.ts";
import { config, listing, time } from "./autopost-fixture.ts";

const sentAt=time("10:00:00");
const links=[{text:"Контакт",href:"https://max.ru/u/example"}];
const pending:StoredEntry={
  ...listing(config.sources[0],1),state:"pending",at:sentAt,plannedAt:sentAt,content:"Контакт",photoCount:1,
  review:{sentAt,step:0,links,previous:["old"],photos:["hash"]},
};

test("the persisted review uses 15, 30 and 60 seconds from the original click across restarts",()=>{
  let review=pending.review;
  for(const delay of [15000,30000,60000]){
    const row:StoredEntry=JSON.parse(JSON.stringify({...pending,review}));
    assert.equal(reviewDue(row),sentAt+delay);
    review=nextReview(row.review);
  }
  assert.equal(review,undefined);
});

test("a late receipt requires a unique new message with the same links and attachments",()=>{
  const receipt={key:"new",text:pending.content,links,at:sentAt+16000,images:["photo"],forwarded:false};
  assert.equal(findReceipt(pending,[receipt]),receipt);
  assert.equal(findReceipt(pending,[{...receipt,key:"old"}]),undefined);
  assert.equal(findReceipt(pending,[{...receipt,at:sentAt-1}]),undefined);
  assert.equal(findReceipt(pending,[{...receipt,links:[]}]),undefined);
  assert.equal(findReceipt(pending,[{...receipt,images:[]}]),undefined);
  assert.equal(findReceipt(pending,[receipt,{...receipt,key:"second"}]),undefined);
  assert.equal(findReceipt({...pending,review:undefined},[receipt]),undefined);
});

test("an unconfirmed publication advances only its own slot and retains the interval",()=>{
  const row={...pending,state:"unconfirmed" as const};
  const progress=autoProgress([row]);
  assert.equal(progress.pending,undefined);
  assert.equal(progress.slot,2);
  assert.equal(completedPositions([row],2).get(1),row);
  assert.equal(autoTiming(config,progress,sentAt+60000,0).due,false);
  assert.equal(autoTiming(config,progress,sentAt+360000,0).due,true);
  const banner=autoProgress([{...row,kind:"banner",slot:null,plannedAt:time("14:02:00")}]);
  assert.equal(banner.slot,0);
  assert.equal(autoTiming(config,banner,time("14:04:00"),0).banner,time("14:02:00")+86400000);
});

test("a rejected database write leaves the editor untouched",async()=>{
  await assert.rejects(deliver({
    reserve:async()=>{throw Error("database");},
    prepare:async()=>assert.fail("Unexpected draft"),
    cancel:async()=>assert.fail("Unexpected cancellation"),
  }),/database/);
});

test("only a failure before the click releases the reservation",async()=>{
  for(const clicked of [false,true]){
    const cancelled:number[]=[];
    await assert.rejects(deliver({
      reserve:async()=>123,
      prepare:async()=>async beforeClick=>{
        if(clicked) await beforeClick();
        throw Error("MAX");
      },
      cancel:async id=>{cancelled.push(id);},
    }),/MAX/);
    assert.deepEqual(cancelled,clicked?[]:[123]);
  }
});
