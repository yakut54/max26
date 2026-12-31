import { test } from "node:test";
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { inListingWindow, listingPages } from "../autopost/listing-history.ts";
import { autoProgress, autoTiming } from "../autopost/autopost-model.ts";
import { config } from "./autopost-fixture.ts";

test("the previous hour is inclusive and cannot extend before 05:00 in Novosibirsk", () => {
  const at = Date.parse("2027-01-01T05:00:00+07:00");
  const now = at + 3600000;
  assert.equal(inListingWindow(at - 1, now), false);
  assert.equal(inListingWindow(at, now), true);
  assert.equal(inListingWindow(at, now+1), false);
  assert.equal(inListingWindow(at+1, now+1), true);
  assert.equal(inListingWindow(at-1, at+1000), false);
  assert.equal(inListingWindow(now, now), true);
  assert.equal(inListingWindow(now + 1, now), false);
  assert.equal(inListingWindow(undefined, now), false);
  assert.equal(inListingWindow(at - 6 * 3600000, now), false);
  assert.equal(inListingWindow(at, at + 19 * 3600000), false);
});

test("an empty search keeps its position and does not postpone a paid publication",()=>{
  const now=Date.parse("2026-12-31T11:00:00+07:00");
  const auto={...config,cycle:["listing","image"] as const};
  const progress={...autoProgress([]),nextAt:now+60000,waitingForListing:true};
  const schedule={...auto,cycle:[...auto.cycle]};
  assert.equal(autoTiming(schedule,progress,now+59999,0).due,false);
  const retry=autoTiming(schedule,progress,now+60000,0);
  assert.equal(retry.kind,"listing");
  assert.equal(retry.due,true);
  assert.equal(progress.slot,0);
  const paid={...schedule,scheduled:[{at:now+30000,url:config.links[0]}]};
  assert.equal(autoTiming(paid,progress,now+30000,0).kind,"scheduled");
  assert.equal(autoTiming(paid,progress,now+30000,0).due,true);
});

test("only the newest 25 messages are examined even if the page has more",{
  skip:!process.env.MAX26_BROWSER_TEST,
},async()=>{
  const browser=await chromium.launch({executablePath:chromium.executablePath()});
  try{
    const page=await browser.newPage();
    const rows=Array.from({length:30},(_,i)=>
      '<div data-window-chat-key="'+(i+1)+'"><div data-bubbles-variant="incoming" data-message-markup>Message</div></div>');
    await page.setContent("<main>"+rows.join("")+"</main>");
    const keys:string[]=[];
    for await(const batch of listingPages(page)) keys.push(...batch.map(message=>message.key));
    assert.equal(keys.length,25);
    assert.equal(keys[0],"30");
    assert.equal(keys.at(-1),"6");
  }finally{await browser.close();}
});
