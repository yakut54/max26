import { test } from "node:test";
import assert from "node:assert/strict";
import { parseTrip, selectTrip, isRepeat } from "./passenger.ts";

const now = Date.parse("2026-12-26T21:00:00+07:00");
const message = { key: "1", at: now, forwarded: false, text: "Завтра утром в 6-7ч нужны 1,2 пассажира из Кызыла в Абакан" };

test("route, departure and local date must be clear", () => {
  const trip = parseTrip(message, now)!;
  assert.equal(trip.route, "Кызыл → Абакан");
  assert.equal(trip.start, Date.parse("2026-12-27T06:00:00+07:00"));
  assert.equal(parseTrip(message, trip.end), undefined);
  assert.equal(parseTrip({ ...message, forwarded: true }, now), undefined);
  assert.equal(parseTrip({ ...message, text: "Завтра в 6-7ч нужны пассажиры в Абакан" }, now), undefined);
  assert.equal(parseTrip({ ...message, text: "Сегодня в 6-7ч нужны пассажиры из Кызыла в Абакан" }, now), undefined);
});

test("the latest ten messages are checked for repeated trips and different drivers", () => {
  const trip = parseTrip(message, now)!;
  const copy = { ...message, key: "2", text: "Завтра 27-го в 06:00 нужны пассажиры из Кызыла в Абакан" };
  assert.ok(isRepeat(parseTrip(copy, now)!, trip));
  const other = { ...message, key: "3", text: "Завтра 27-го в 17-18 часов нужны пассажиры из Красноярска в Кызыл" };
  assert.equal(selectTrip([other, copy], [trip], now)?.key, "3");
  assert.equal(selectTrip([other, ...Array(10).fill(copy)], [trip], now), undefined);
  const first = parseTrip({ ...message, text: message.text + " 8 000 123 4567" }, now)!;
  const second = parseTrip({ ...copy, text: copy.text + " +7 000 123 4567" }, now)!;
  assert.ok(isRepeat(first, second));
  assert.equal(isRepeat(first, parseTrip({ ...copy, text: copy.text + " +7 000 123 4568" }, now)!), false);
});
