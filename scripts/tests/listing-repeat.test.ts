import { test } from "node:test";
import assert from "node:assert/strict";
import { listingRepeatCheck } from "../autopost/listing-repeat.ts";
import { publishableListing } from "../passenger/listing.ts";
import { config, listing } from "./autopost-fixture.ts";
import type { Message } from "../passenger/passenger.ts";
import type { StoredEntry } from "../autopost/autopost-store.ts";

const sent = Date.parse("2026-12-31T15:35:29+07:00");
const now = Date.parse("2027-01-01T07:31:07+07:00");
const first = {key:"old",at:sent,forwarded:false,text:"Завтра 1-го января увезу из Кызыла в Красноярск в 17:30 89230000000"};
const current = {...first,key:"new",at:now,text:first.text.replace("Завтра","Сегодня")};
const trip = publishableListing(current,now)!;
const entry:StoredEntry = {...listing(config.sources[0],1),at:sent,content:first.text,trip:publishableListing(first,sent)};
const posts = (count:number):Message[] => Array.from({length:count},(_,i)=>({
  key:String(i),text:"",photoCount:1,forwarded:false,at:sent+1000*(i+1),
}));

test("both thresholds must be exceeded, including across midnight",()=>{
  const rows = [first,...posts(11)];
  const retry = (at:number,count:number) => listingRepeatCheck([entry],rows.slice(0,count+1),at)(trip);
  assert.match(retry(sent+36000000,11)!,/10 часов/);
  assert.match(retry(now,10)!,/10 сообщений/);
  assert.equal(retry(sent+36000001,11),undefined);
  assert.equal(retry(now,11),undefined);
});

test("manual posts count and journal entries are not counted twice",()=>{
  const history:StoredEntry[] = posts(7).map((p,i)=>({...entry,id:i+2,at:p.at!,kind:"image",trip:undefined}));
  assert.ok(listingRepeatCheck([...history,entry],[first,...posts(7)],now)(trip));
  assert.equal(listingRepeatCheck([...history,entry],[first,...posts(11)],now)(trip),undefined);
  assert.equal(listingRepeatCheck([entry],posts(11),now)(trip),undefined);
  assert.ok(listingRepeatCheck([entry],[first,...posts(11),current],now)(trip));
});

test("an unconfirmed post still blocks repetition and a newer match resets the count",()=>{
  const rows = [first,...posts(11)];
  assert.ok(listingRepeatCheck([{...entry,state:"unconfirmed"}],rows,now)(trip));
  const latest = {...entry,id:2,at:now-3600000};
  assert.ok(listingRepeatCheck([latest,entry],rows,now)(trip));
  assert.equal(listingRepeatCheck([{...entry,state:"cancelled"}],[],now)(trip),undefined);
});
