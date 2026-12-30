import { test } from "node:test";
import assert from "node:assert/strict";
import { autoProgress, autoTiming, dayStart, upcomingPosts, type AutoEntry, type ScheduledPost } from "../autopost/autopost-model.ts";
import { changeScheduledPosts } from "../admin/scheduled-posts.ts";
import type { Operation } from "../admin.ts";
import { config } from "./autopost-fixture.ts";

const times = [
  "2026-12-30T10:00:00+07:00", "2026-12-30T16:00:00+07:00", "2026-12-30T21:00:00+07:00",
  "2026-12-31T10:00:00+07:00", "2026-12-31T16:00:00+07:00", "2026-12-31T21:00:00+07:00",
  "2027-01-01T10:00:00+07:00",
].map(value=>Date.parse(value));
const scheduled:ScheduledPost[] = times.map(at=>({at,url:config.links[0]}));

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

test("a restart keeps delayed posts in the queue until the end of their local day",()=>{
  const auto={...config,scheduled};
  const progress=autoProgress([]);
  assert.equal(autoTiming(auto,progress,times[0]+60000,0).kind,"scheduled");
  assert.equal(autoTiming(auto,progress,times.at(-1)!+60000,0).kind,"scheduled");
});

test("daily posts repeat at local time and coexist with one-time posts",()=>{
  const auto={...config,scheduled:[...scheduled]};
  const url="https://max.ru/channel_gruzidogruzipereezdKrai/AaLCGqsrAs4";
  const first=times[0]+3600000;
  const op={action:"autopostSchedule",url,daily:true,times:[first,first+6*3600000]} as Operation;
  changeScheduledPosts(auto,op,times[0]-86400000);
  assert.equal(auto.scheduled.length,9);
  const next=upcomingPosts(auto.scheduled,first+86400000);
  assert.equal(next.find(post=>post.daily)?.at,first+86400000);
  const after=upcomingPosts(auto.scheduled,times.at(-1)!+60000);
  assert.deepEqual(after.map(post=>post.at),[times.at(-1),first+2*86400000,first+2*86400000+6*3600000]);
  assert.throws(()=>changeScheduledPosts(auto,op,times[0]-86400000));
  assert.throws(()=>changeScheduledPosts(auto,{...op,times:[first+86400000],daily:false},times[0]));
  assert.throws(()=>changeScheduledPosts(auto,{...op,times:[times[0]+(4*60+2)*60000]},times[0]));
  changeScheduledPosts(auto,{...op,replaceAt:first,times:[first+60000]},times[0]);
  assert.equal(auto.scheduled.length,9);
  changeScheduledPosts(auto,{...op,action:"autopostRemoveSchedule",replaceAt:first+60000},times[0]);
  assert.equal(auto.scheduled.length,8);
  assert.equal(auto.scheduled.filter(post=>post.daily).length,1);
});
