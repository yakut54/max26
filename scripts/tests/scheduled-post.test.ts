import { test } from "node:test";
import assert from "node:assert/strict";
import { autoProgress, autoTiming, dayStart, type AutoEntry } from "../autopost/autopost-model.ts";
import { config } from "./autopost-fixture.ts";

const times = [
  "2026-12-30T10:00:00+07:00", "2026-12-30T16:00:00+07:00", "2026-12-30T21:00:00+07:00",
  "2026-12-31T10:00:00+07:00", "2026-12-31T16:00:00+07:00", "2026-12-31T21:00:00+07:00",
  "2027-01-01T10:00:00+07:00",
].map(value=>Date.parse(value));
const scheduled = times.map(at=>({at,url:config.links[0]}));

test("seven fixed posts cross the year boundary without advancing the cycle",()=>{
  const entries: AutoEntry[] = [];
  for(const [index,post] of scheduled.entries()){
    const auto={...config,scheduled:scheduled.slice(index)};
    const before={...autoProgress(entries),bannerDay:dayStart(post.at)};
    assert.equal(autoTiming(auto,before,post.at-60000,0).reserved,true);
    assert.equal(autoTiming(auto,before,post.at-1,0).due,false);
    const timing=autoTiming(auto,before,post.at,0);
    assert.equal(timing.kind,"scheduled");
    assert.equal(timing.due,true);
    assert.equal(timing.plannedAt,post.at);
    assert.deepEqual(timing.scheduled,post);
    assert.equal(autoTiming({...auto,status:"paused"},before,post.at,0).due,false);
    assert.equal(autoTiming(auto,before,post.at,post.at+20000).due,false);
    entries.unshift({id:index+1,slot:null,kind:"scheduled",state:"confirmed",source:post.url,
      at:post.at,plannedAt:post.at,content:"",fingerprint:String(post.at),photoCount:1});
    assert.equal(autoProgress(entries).slot,before.slot);
    assert.notEqual(autoTiming({...auto,scheduled:scheduled.slice(index+1)},before,post.at,0).kind,"scheduled");
  }
});

test("an expired time does not trigger a late post after a restart",()=>{
  const auto={...config,scheduled};
  const progress=autoProgress([]);
  assert.notEqual(autoTiming(auto,progress,times[0]+60000,0).kind,"scheduled");
  assert.notEqual(autoTiming(auto,progress,times.at(-1)!+60000,0).kind,"scheduled");
});
