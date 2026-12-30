import { test } from "node:test";
import assert from "node:assert/strict";
import { parseListing, publishableListing } from "../passenger/listing.ts";
import { isRepeat, tripDeadline } from "../passenger/passenger.ts";

const now = Date.parse("2026-12-29T20:20:00+07:00");
const message = (text: string) => ({ key: "1", at: now, text, forwarded: false });

test("before 04:00 local time tomorrow means the coming morning unless a date is specified", () => {
  const at = Date.parse("2026-12-31T02:20:08+07:00");
  const published = Date.parse("2026-12-31T06:26:42+07:00");
  const today = Date.parse("2026-12-31T00:00:00+07:00");
  const tomorrow = Date.parse("2027-01-01T00:00:00+07:00");
  const post = { ...message("Завтра Утром!!!увезу пассажиров Из Кызыла В Абакан 2000тр\nтел 89230000000"), at };
  assert.equal(publishableListing(post,published)?.start,today);
  assert.equal(publishableListing({...post,at:today+4*3600000-1},published)?.start,today);
  assert.equal(publishableListing({...post,at:today+4*3600000},published)?.start,tomorrow);
  assert.equal(publishableListing({...post,forwarded:true},published),undefined);
  for (const date of ["1 января","01.01.2027","1-го"]) {
    const text = post.text.replace("Завтра","Завтра "+date);
    assert.equal(publishableListing({...post,text},published)?.start,tomorrow);
  }
  const text = "Завтра утром в 6:00 нужны пассажиры из Кызыла в Абакан 89230000000";
  assert.equal(publishableListing({...post,text},published),undefined);
  assert.equal(publishableListing({...post,text},at)?.start,today+6*3600000);
});

test("autopost requires a phone in the visible text, even for a valid trip",()=>{
  const route="Завтра еду из Кызыла в Абакан, возьму пассажиров";
  const reasons:string[]=[];
  assert.equal(publishableListing(message(route),now,r=>reasons.push(r)),undefined);
  assert.deepEqual(reasons,["Нет телефона в тексте"]);
  for(const suffix of [" 12:30 30.12.2026"," 8923456789"," 892345678901"," 89234\n567890"])
    assert.equal(publishableListing(message(route+suffix),now),undefined);
  for(const phone of ["+7 (923) 000-00-00","8 923 000 00 00","89230000000"])
    assert.ok(publishableListing(message(route+"\n"+phone),now)?.contact);
});

test("autopost accepts passenger requests and schedules with clear routes", () => {
  const examples = [
    "Кто завтра едет с Абакана в Саяногорск вечером?",
    "Кто завтра в 13:00 едет с Абакана до Красноярска Аэропорт Надо 2 места",
    "ЕЖЕДНЕВНО ❗ Минусинск-Абакан-Красноярск ⏰ 8.30 Красноярск-Абакан-Минусинск ⏰ 16.00",
    "ВОДИТЕЛЬ Завтра утром в 05:00-05:30 еду с Минусинска-Абакана до Красноярска. Возьму попутчиков. Обратно после 14:00.",
    "Ежедневно Абакан-Шира-Томск в 8:30 Томск-Шира-Абакан в 8:30",
    "Есть кто завтра едет с Красноярска до Абакана 30.12 с утра часов с 9 нужно одно место и багаж",
    "Добрый вечер! 1 января прилет в 17:25 Емельяново, надо уехать в Абакан 2 человека",
    "Минусинск-Емельянова аэропорт завтра,",
  ];
  for (const text of examples) assert.ok(parseListing(message(text), now), text);
  assert.equal(parseListing(message(examples[6]), now)?.route, "Емельяново → Абакан");
});

test("exclude carrier timetables, keep a single return trip",()=>{
  for(const text of [
    "ЕЖЕДНЕВНЫЕ 💯%РЕЙСЫ ПО МАРШРУТУ Минусинск-Абакан-Красноярск ⏰7:00 7:30 8:00 Абакан ⏰7:30 8:00 8:30",
    "ЕЖЕДНЕВНО Пассажирские перевозки Красноярск-Минусинск выезд 7:30 | 9:30 от ж/д вокзала 8:00 | 10:00",
    "Выезды из: ➡ Минусинска 06:30; 8:00 ➡Абакана 07:00; 8:30 ➡ Красноярска 11:30; 22:30",
    "Ежедневные рейсы САЯНОГОРСК / Бея / Черёмушки ⮂ КРАСНОЯРСК - из САЯНОГОРСКА - 8:00, 22:00",
  ]) assert.equal(parseListing(message(text),now),undefined);
  assert.ok(parseListing(message("Завтра в 7:00 еду из Абакана в Кызыл, возьму пассажиров. Обратно в 16:00"),now));
});

test("autopost reads numeric dates, stop names, arrows and driver offers", () => {
  const examples = [
    ["30.12 Нужны пассажиры из Абакана в Кызыл, выезд 16-18.", 16],
    ["30.12 с утра нужны пассажиры из Абакана в Кызыл, выезд 7-8 часов", 7],
    ["Завтра 30-го Увезу из Кызыла в Абакан доставлю посылки Выезд 14:00ч Осталось 2 место", 14],
    ["Завтра 30-го нужны пассажиры из Красноярска в Кызыл. Выезд с ПЛАНЕТЫ 12-14ч", 12],
    ["Завтра 30-го Декабря увезем пассажиров ИЗ Красноярска ➡️ В Кызыл ➡️ Выезд 17:30.", 17.5],
  ] as const;
  for (const [text, hour] of examples) {
    const trip = parseListing(message(text), now);
    assert.ok(trip, text);
    assert.equal(tripDeadline(trip), Date.parse("2026-12-30T00:00:00+07:00") + hour * 3600000);
    assert.equal(parseListing(message(text), tripDeadline(trip)), undefined);
  }
});

test("autopost still rejects expired, incomplete and repeated offers", () => {
  for (const text of [
    "Завтра в 13:00 нужны пассажиры",
    "Кызыл, Абакан, есть места",
    "Сегодня в 13:00 кто едет из Абакана в Кызыл?",
    "Вчера из Кызыла в Абакан нужны пассажиры",
    "Кто завтра едет из Кызыла в Абакан? https://max.ru/join/test",
  ]) assert.equal(parseListing(message(text), now), undefined, text);
  const text = "Кто завтра едет из Кызыла в Абакан вечером?";
  const first = parseListing(message(text), now)!;
  const copy = parseListing({ ...message(text), key: "2" }, now)!;
  assert.ok(isRepeat(copy, first));
  assert.equal(parseListing(message(text), now + 86400001), undefined);
});

test("a future return does not revive an expired departure", () => {
  const sent = Date.parse("2026-12-29T08:57:00+07:00");
  const departure = Date.parse("2026-12-29T13:30:00+07:00");
  const text = "Сегодня 29.12 в 13:30-14:30 еду с Красноярска через Абакан в Минусинск. " +
    "Возьму попутчиков. Обратно с Минусинска поеду завтра 30 декабря в 7:00-8:00";
  const offer = { ...message(text), at: sent };
  assert.equal(tripDeadline(parseListing(offer, departure - 1)!), departure);
  assert.equal(parseListing(offer, departure), undefined);
  assert.equal(parseListing(offer, now), undefined);
  const multiple = { ...offer, text: "Сегодня Красноярск-Кызыл. Выезд 17-20ч; 21-23ч" };
  assert.equal(parseListing(multiple, now), undefined);
  const tomorrow = { ...offer, text: "Завтра Красноярск-Кызыл. Выезд 17-20ч; 21-23ч" };
  assert.ok(parseListing(tomorrow, now));
});

test("autopost rejects a missing origin or destination even with a phone", () => {
  for (const text of ["Пассажир в Абакан", "Пассажир из Кызыла", "Черногорск 2 пассажира 23:00",
    "В Абакан 1пассажир срочно 1500₽", "Пассажир в Абакан, встреча в Абакане", "Из Кызыла в Кызыл пассажир"]) {
    const reasons:string[]=[];
    assert.equal(publishableListing(message(text+" 89230000000"), now, reason=>reasons.push(reason)), undefined);
    assert.deepEqual(reasons, ["Нет двух точек маршрута"]);
  }
  assert.ok(publishableListing(message("Пассажир в Абакан из Кызыла 89230000000"), now));
});

test("autopost includes short passenger requests with two distinct stops", () => {
  const examples = [
    "Ежедневно Минусинск-Абакан-Красноярск и в обратном направлении ⏰7:00",
    "Водитель. Выезжаю 30.12.26 выезд с Абакана в 3:00 до Красноярска. Есть 4 места",
    "Минусинск-Емельянова аэропорт завтра,",
    "Добрый вечер! 1 января прилет в 17:25 Емельяново, надо уехать в Абакан 2 человека",
    "Есть кто завтра едет с Красноярска до Абакана 30.12 с утра часов с 9 нужно одно место и багаж",
    "Ежедневно Абакан-Шира-Томск в 8:30 Томск-Шира-Абакан в 8:30",
    "ЗАВТРА УТРОМ УВЕЗУ С АБАКАНА В КЫЗЫЛ НА МИКРОАВТОБУСЕ ФОРД 2000Р.",
    "Завтра с утра часов 6-5 утра едет 1 пассажи с Минусинска до Кызыла",
    "Из Абакана Кызыл Нужны Пассажиры Выезд",
    "Абакана Кызыл Нужны Пассажиры Выезд",
    "Увезу из Абакана в Кызыл Передам посылки",
  ];
  for (const text of examples) assert.ok(parseListing(message(text), now), text);
  const urgent=message("Из Кызыла в Абакан 1 пассажир срочно 1500₽");
  assert.ok(parseListing(urgent, now));
  assert.equal(parseListing(urgent, now + 30 * 60000), undefined);
  assert.equal(parseListing(message(examples[1]), now)?.start, Date.parse("2026-12-30T03:00:00+07:00"));
});
