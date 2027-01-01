import { test } from "node:test";
import assert from "node:assert/strict";
import { translateListing } from "../passenger/translate-listing.ts";
import { listingRepeatCheck } from "../autopost/listing-repeat.ts";
import type { Translate } from "../passenger/translation-agent.ts";
import { config, listing } from "./autopost-fixture.ts";

const now = Date.parse("2027-01-01T14:00:00+07:00");
const phone = "8 (923) 000-00-00";
const message = (text: string) => ({ key: "one", text, at: now, forwarded: false, photoCount: 1 });
const local: Translate = async () => assert.fail("Unexpected request");
const reject = (reason: string) => assert.fail(reason);
const original = message("кызылдан абаканче 1 пассажир бар 1500ке\n" + phone);

test("short requests retain the original, phone and price without an API call", async () => {
  const result = await translateListing(original, now, reject, local);
  assert.equal(result?.text, "Из Кызыла в Абакан едет 1 пассажир за 1500 ₽.\n" + phone);
  assert.equal(result?.trip.originalText, original.text);
  assert.equal(result?.trip.route, "Кызыл → Абакан");
  const back = message("Абакан дан Кызылче 2пассажира бар тел: " + phone);
  const translated = await translateListing(back, now, reject, local);
  assert.equal(translated?.text, "Из Абакана в Кызыл едут 2 пассажира. тел: " + phone);
  const dated = await translateListing(message("Кызылдан Абаканче 2 кижи бар. Завтра в 16:00.\n" + phone), now, reject, local);
  assert.equal(dated?.text, "Из Кызыла в Абакан едут 2 пассажира. Завтра в 16:00.\n" + phone);
});

test("Russian text stays intact and the same route in both languages counts once", async () => {
  const translated = await translateListing(original, now, reject, local);
  const russian = message("Из Кызыла в Абакан есть 1 пассажир за 1500 руб\n" + phone);
  const plain = await translateListing(russian, now, reject, local);
  assert.equal(plain?.text, russian.text);
  assert.equal(plain?.trip.originalText, undefined);
  const entry = { ...listing(config.sources[0], 1), at: now, trip: translated!.trip, content: translated!.text };
  assert.match(listingRepeatCheck([entry], [], now)(plain!.trip)!, /Повтор/);
  assert.match(listingRepeatCheck([], [russian], now)(translated!.trip)!, /Повтор/);
});

test("agent sees no phone and the message retains the original contact and emoji", async () => {
  const source = message("🚕 Кызылдан Абаканче 2 кижи бар. Завтра в 16:00.\n" + phone);
  const answer = "Из Кызыла в Абакан едут 2 пассажира. Завтра в 16:00.";
  const result = await translateListing(source, now, reject, async input => {
    assert.equal(input, "из Кызыла в Абакан 2 кижи бар. Завтра в 16:00.");
    return { role: "passenger", text: answer };
  });
  assert.equal(result?.text, "🚕 " + answer + "\n" + phone);
  assert.equal(result?.trip.start, Date.parse("2027-01-02T16:00:00+07:00"));
  const people = await translateListing(source, now, reject, async () => ({
    role: "passenger", text: answer.replace("пассажира", "человека"),
  }));
  assert.equal(people?.trip.start, result?.trip.start);
});

test("reject changes in route, role, time, date, passenger count, price or emoji", async () => {
  const source = message("Кызылдан Абаканче 2 кижи бар 1500ке. 🚕 Завтра в 16:00.\n" + phone);
  const valid = "Из Кызыла в Абакан едут 2 пассажира за 1500 ₽. 🚕 Завтра в 16:00.";
  for (const text of [
    valid.replace("Из Кызыла в Абакан", "Из Абакана в Кызыл"),
    valid.replace("2 пассажира", "1 пассажир"), valid.replace("1500", "1400"),
    valid.replace("16:00", "17:00"), valid.replace("Завтра", "Сегодня"),
    valid.replace("🚕", ""), valid.replace("едут", "едет"),
  ]) {
    assert.equal(await translateListing(source, now, () => {}, async () => ({ role: "passenger", text })), undefined);
  }
  assert.equal(await translateListing(source, now, () => {}, async () => ({ role: "driver", text: valid })), undefined);
});

test("ambiguous, expired or incomplete posts and agent errors are skipped", async () => {
  for (const text of ["Кызылдан 1 пассажир бар", "Абакан дан Кызылче 3 пассажир 1500р",
    "Кызылдан Абаканче сегодня в 11:00 1 пассажир бар"]) {
    assert.equal(await translateListing(message(text + "\n" + phone), now, () => {}, local), undefined);
  }
  assert.equal(await translateListing(message("Кызылдан Абаканче 1 пассажир бар"), now, () => {}, local), undefined);
  const source = message("🚕 Кызылдан Абаканче 2 кижи бар. Завтра в 16:00. Срочно!\n" + phone);
  const reasons: string[] = [];
  assert.equal(await translateListing(source, now, r => reasons.push(r), async () => { throw Error("Timeout"); }), undefined);
  assert.deepEqual(reasons, ["Ошибка ProxyAPI"]);
});
