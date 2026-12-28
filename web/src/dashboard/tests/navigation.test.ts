import { test } from "node:test";
import assert from "node:assert/strict";
import { pages, pageUrl, readRoute } from "../navigation.ts";

test("each section opens directly and an invalid address falls back to the overview",()=>{
  for(const page of pages) assert.equal(readRoute(pageUrl(page)).page,page);
  assert.equal(readRoute("").page,"Обзор");
  assert.equal(readRoute("#unknown").page,"Обзор");
  assert.equal(readRoute("#journal/events").events,true);
  assert.equal(readRoute("#chats/manage").manage,true);
  assert.equal(readRoute("#chats/archive").manage,true);
  assert.equal(readRoute("#chats/archive").archive,true);
  assert.equal(readRoute("#mailings/archive").page,"Рассылки");
  assert.equal(readRoute("#mailings/archive").archive,true);
});

test("journal filters survive a refresh and reject invalid query values",()=>{
  const filters={chatId:"/-123",campaign:"auto",date:Date.parse("2026-12-28T00:00:00+07:00"),number:3};
  const route=readRoute(pageUrl("Журнал",filters));
  assert.equal(route.page,"Журнал");
  assert.deepEqual({chatId:route.chatId,campaign:route.campaign,date:route.date,number:route.number},filters);
  const invalid=readRoute("#journal?chat=bad&campaign=x&date=NaN&page=-1");
  assert.equal(invalid.chatId,"");
  assert.equal(invalid.campaign,"");
  assert.equal(invalid.date,undefined);
  assert.equal(invalid.number,1);
});
