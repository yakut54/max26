import { test } from "node:test";
import assert from "node:assert/strict";
import { parseTrip, selectTrip, isRepeat, formatListing, fingerprint } from "../passenger/passenger.ts";
import { messageTime } from "../passenger/trip-time.ts";

const now = Date.parse("2026-12-26T21:00:00+07:00");

test("only white squares at the start of listing lines become visible bullets",()=>{
  const original="‼️ Выезд\n▫️Места 💺\n▫️  Багаж 📦\n▫Билеты 🎫\nВ пути ▫️ остановка\n\n☎️";
  const formatted=formatListing(original);
  assert.equal(formatted,"‼️ Выезд\n🔹 Места 💺\n🔹 Багаж 📦\n🔹 Билеты 🎫\nВ пути ▫️ остановка\n\n☎️");
  assert.equal(fingerprint(original),fingerprint(formatted));
});
const message = { key: "1", at: now, forwarded: false, text: "Завтра утром в 6-7ч нужны 1,2 пассажира из Кызыла в Абакан" };

test("a missing date separator requires agreement with the visible MAX clock", () => {
  const key = String((BigInt(now) << 16n) + 2n);
  assert.equal(messageTime(key, "09:00 PM", now), now);
  assert.equal(messageTime(key, "21:00", now), now);
  assert.equal(messageTime(key, "09:00 AM", now), undefined);
  assert.equal(messageTime(key, "21:00", now + 86400001), undefined);
});

test("route, departure and local date must be clear", () => {
  const trip = parseTrip(message, now)!;
  assert.equal(trip.route, "Кызыл → Абакан");
  assert.equal(trip.start, Date.parse("2026-12-27T06:00:00+07:00"));
  assert.equal(parseTrip(message, trip.end), undefined);
  assert.equal(parseTrip({ ...message, forwarded: true }, now), undefined);
  assert.equal(parseTrip({ ...message, text: "Завтра в 6-7ч нужны пассажиры в Абакан" }, now), undefined);
  assert.equal(parseTrip({ ...message, text: "Сегодня в 6-7ч нужны пассажиры из Кызыла в Абакан" }, now), undefined);
});

test("do not silently choose the first city or time from an ambiguous listing", () => {
  assert.equal(parseTrip({ ...message, text: "Завтра нужны пассажиры из Кызыла в Абакан Красноярск. Выезд 14ч 18ч" }, now), undefined);
  assert.equal(parseTrip({ ...message, text: "Завтра нужны пассажиры из Кызыла в Абакан. Выезд 14ч 18ч" }, now), undefined);
});

test("the default search checks 25 messages and an explicit limit overrides it", () => {
  const trip = parseTrip(message, now)!;
  const copy = { ...message, key: "2", text: "Завтра 27-го в 06:00 нужны пассажиры из Кызыла в Абакан" };
  assert.ok(isRepeat(parseTrip(copy, now)!, trip));
  const other = { ...message, key: "3", text: "Завтра 27-го в 17-18 часов нужны пассажиры из Красноярска в Кызыл" };
  assert.equal(selectTrip([other, copy], [trip], now)?.key, "3");
  assert.equal(selectTrip([other, ...Array(24).fill(copy)], [trip], now)?.key, "3");
  assert.equal(selectTrip([other, ...Array(25).fill(copy)], [trip], now), undefined);
  assert.equal(selectTrip([other, ...Array(19).fill(copy)], [trip], now, false, 20)?.key, "3");
  assert.equal(selectTrip([other, ...Array(20).fill(copy)], [trip], now, false, 20), undefined);
  const first = parseTrip({ ...message, text: message.text + " 8 000 123 4567" }, now)!;
  const second = parseTrip({ ...copy, text: copy.text + " +7 000 123 4567" }, now)!;
  assert.ok(isRepeat(first, second));
  assert.equal(isRepeat(first, parseTrip({ ...copy, text: copy.text + " +7 000 123 4568" }, now)!), false);
});

test("a new phone number does not make the same passenger offer new", () => {
  const at = Date.parse("2026-12-27T08:38:00+07:00");
  const text = "Сегодня 27-го нужны 3 пассажира с Аэропорта Красноярска в Кызыл на комфортном 7- мест, выезд 10ч\nТ: ";
  const first = {...message, at, text: text + "8000-123-4567", images: ["first.jpg"]};
  const second = {...first, key: "2", text: text + "+7 (000) 987-6543", images: ["second.jpg"]};
  const previous = parseTrip(first, at)!;
  assert.equal(selectTrip([second], [previous], at), undefined);
  assert.equal(selectTrip([{...second, text: second.text.replace("10ч", "11ч")}], [previous], at)?.key, "2");
});

test("image mode selects only a new listing with a photo, normal mode accepts either", () => {
  const photo = { ...message, images: ["photo.jpg"] };
  const plain = { ...message, key: "2", text: "Завтра в 12:00 нужны пассажиры из Абакана в Кызыл" };
  assert.equal(selectTrip([photo, plain], [], now)?.key, "2");
  assert.equal(selectTrip([photo, plain], [], now, true)?.key, "1");
  assert.equal(selectTrip([photo, plain], [parseTrip(photo, now)!], now, true), undefined);
});

test("two departure times and a multi-stop itinerary are valid passenger offers", () => {
  const first = parseTrip({ ...message, forwarded: true,
    text: "Завтра 27-го нужны пассажиры из Красноярска в Кызыл встречу с аэропорта выезд 6:00 9:00" }, now)!;
  assert.equal(first.route, "Красноярск → Кызыл");
  assert.deepEqual(first.departures, [6, 9].map(hour => Date.parse("2026-12-27T0" + hour + ":00:00+07:00")));
  const second = parseTrip({ ...message, text: "📌27,28,29,30 декабря выезжаю с Красноярска в Абакан, Минусинск, Черногорск 12.30-13.00 Аэропорт С Минусинска в 6:00 С Абакана в 6:30" }, now)!;
  assert.equal(second.route, "Красноярск → Абакан, Минусинск, Черногорск");
  assert.equal(second.start, Date.parse("2026-12-27T12:30:00+07:00"));
  assert.equal(second.end, Date.parse("2026-12-27T13:00:00+07:00"));
});

test("a delivery note after the destination is not a city",()=>{
  const trip=parseTrip({...message,text:"Завтра нужны пассажиры из Кызыла в Красноярск, довезем до адреса. Выезд 16-17 часов"},now);
  assert.equal(trip?.route,"Кызыл → Красноярск");
});
