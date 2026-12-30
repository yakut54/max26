import { test } from "node:test";
import assert from "node:assert/strict";
import { autoProgress, autoTiming, dayStart, prefix, type ScheduledPost } from "../autopost/autopost-model.ts";
import { completeSchedule, splitSchedule } from "../autopost/paid-queue.ts";
import { matchingDraft } from "../autopost/draft-recovery.ts";
import { verifiedCopy } from "../autopost/paid-material.ts";
import { postKey } from "../autopost/autopost-post.ts";
import { changeScheduledPosts } from "../admin/scheduled-posts.ts";
import { scheduledRows } from "../../web/src/dashboard/autopost/scheduled-rows.ts";
import type { Operation } from "../admin.ts";
import { config, listing } from "./autopost-fixture.ts";

const minute = 60000;
const start = Date.parse("2026-12-30T10:00:00+07:00");
const tomorrow = dayStart(start)+86400000;
const url = prefix+"AaLCG5-LVsI";
const dailyUrl = prefix+"AaLCGqsrAs4";
const posts: ScheduledPost[] = [0,1,6,7,11].map((hours,index) => ({
  at:start+hours*60*minute, url:index%2 ? dailyUrl : url, daily:index%2===1,
}));

test("all five paid slots survive a normal retry, a delayed banner and a restart",()=>{
  let scheduled=posts;
  for (const post of posts) {
    const now=post.at+21*minute;
    const progress={...autoProgress([]),nextAt:now+6*minute};
    const timing=autoTiming({...config,scheduled:structuredClone(scheduled)},progress,now,0);
    assert.equal(timing.kind,"scheduled");
    assert.equal(timing.due,true);
    assert.equal(timing.plannedAt,post.at);
    assert.equal(autoTiming({...config,scheduled},progress,now,now+minute).reserved,true);
    scheduled=completeSchedule(scheduled,post.at,post.url);
  }
  assert.deepEqual(scheduled.map(post=>post.at),[posts[1].at+86400000,posts[3].at+86400000]);
});

test("a retry cannot consume another paid slot or remove an earlier debt",()=>{
  const now=posts[1].at;
  const progress={...autoProgress([]),paidRetries:{[start]:now+30000}};
  const auto={...config,scheduled:posts};
  const waiting=autoTiming(auto,progress,now-1000,0);
  assert.equal(waiting.reserved,true);
  assert.equal(waiting.nextAt,now);
  assert.equal(autoTiming(auto,progress,now,0).plannedAt,now);
  const scheduled=completeSchedule(posts,now,dailyUrl);
  assert.equal(autoTiming({...auto,scheduled},progress,now+minute,0).plannedAt,start);
  assert.equal(autoTiming(auto,autoProgress([]),now,0).plannedAt,now);
  assert.equal(autoTiming(auto,progress,start+minute,0).due,false);
  assert.equal(autoTiming(auto,progress,start+minute,0).priority,true);
});

test("previous days stay visible and can be rescheduled without losing today's daily post",()=>{
  const auto={...config,scheduled:posts};
  assert.equal(scheduledRows(posts,[],tomorrow).previous.length,5);
  assert.equal(splitSchedule(posts,tomorrow).queue.length,2);
  const at=tomorrow+5*60*minute;
  changeScheduledPosts(auto,{action:"autopostSchedule",replaceAt:posts[1].at,url:dailyUrl,times:[at]} as Operation,tomorrow);
  assert.equal(auto.scheduled.filter(post=>post.daily).length,2);
  assert.equal(auto.scheduled.filter(post=>post.at===at).length,1);
  const result=completeSchedule(auto.scheduled,posts[3].at+86400000,dailyUrl);
  assert.equal(splitSchedule(result,tomorrow).held.length,4);
});

test("an uncertain click blocks only its own post and never counts as confirmed",()=>{
  const row={...listing(config.sources[0],1),state:"unconfirmed" as const,kind:"scheduled" as const,
    source:url,plannedAt:start,at:start,slot:null};
  const progress=autoProgress([row]);
  const next=autoTiming({...config,scheduled:posts},progress,posts[1].at,0);
  assert.equal(next.scheduled?.at,posts[1].at);
  const rows=scheduledRows(posts,[row],start+minute);
  assert.equal(rows.today[0].status,"unconfirmed");
  assert.equal(rows.next.some(item=>item.post.at===start),false);
  assert.equal(scheduledRows(posts,[],start+minute).next[0].status,"late");
});

test("only intact draft text, links and a verified prefix of the original photos can be removed",()=>{
  const links=[{text:"MAX",href:"https://max.ru/example"}];
  const draft={text:"MAX  \n🚛  1",links,photos:["a","b"]};
  assert.ok(matchingDraft(draft,"",[],["a"]));
  assert.ok(matchingDraft(draft,"MAX\n🚛  1",links,["a","b"]));
  assert.equal(matchingDraft(draft,"MAX\n🚛 1",links,["a"]),false);
  assert.equal(matchingDraft(draft,draft.text,[],["a"]),false);
  assert.equal(matchingDraft(draft,"",[],["b"]),false);
  assert.equal(matchingDraft(draft,"",[],["a","b","extra"]),false);
  assert.equal(matchingDraft(draft,"изменено",links,["a"]),false);
});

test("a paid copy retains photos without signed source URLs and rejects missing attachments",()=>{
  const post={kind:"link" as const,source:url,fingerprint:postKey(url),
    message:{key:"source",forwarded:false,text:"🚛",photoCount:1,images:["temporary-url"]},
    images:[{type:"image/jpeg",data:"YQ=="}]};
  const copy=verifiedCopy(post);
  assert.deepEqual(copy.message.images,["0"]);
  assert.deepEqual(copy.images,post.images);
  assert.throws(()=>verifiedCopy({...post,images:[]}));
});
