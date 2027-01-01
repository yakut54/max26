import { test } from "node:test";
import assert from "node:assert/strict";
import { clock, clockShort, dayStamp, formatCountdown, momentLabel, stamp } from "./format.ts";

// Spaces are normalized because some ICU builds separate date and time with a non-breaking space.
const plain=(value:string)=>value.replaceAll(/\s/gu," ");

test("timestamps follow Novosibirsk time",()=>{
  // 22:18 UTC on the 24th is already 05:18 on the 25th in Novosibirsk (UTC+7).
  const at=Date.parse("2026-12-24T22:18:13Z");
  assert.equal(plain(stamp(at)),"25.12.2026, 05:18:13");
  assert.equal(clock(at),"05:18:13");
  assert.equal(clockShort(at),"05:18");
  assert.equal(plain(momentLabel(at,at)),"05:18");
  assert.equal(plain(momentLabel(at,at+86400000)),"25.12, 05:18");
  assert.equal(plain(dayStamp(at)),"25.12.2026");
  assert.equal(stamp(null),"—");
  assert.equal(stamp(0),"—");
  assert.equal(stamp(undefined),"—");
});

test("countdown rounds up to whole seconds and never goes negative",()=>{
  assert.equal(formatCountdown(742000,"Проверка чата"),"12 мин 22 сек");
  assert.equal(formatCountdown(7200000,"Сейчас"),"2 ч 00 мин 00 сек");
  assert.equal(formatCountdown(3661000,"Сейчас"),"1 ч 01 мин 01 сек");
  assert.equal(formatCountdown(1000,"Проверка чата"),"0 мин 01 сек");
  assert.equal(formatCountdown(0,"Проверка чата"),"Проверка чата");
  assert.equal(formatCountdown(-5000,"Проверка чата"),"Проверка чата");
});
