import { test } from "node:test";
import assert from "node:assert/strict";
import { parseListing, publishableListing } from "../passenger/listing.ts";
import { isRepeat, tripDeadline } from "../passenger/passenger.ts";

const now = Date.parse("2026-12-29T20:20:00+07:00");
const message = (text: string) => ({ key: "1", at: now, text, forwarded: false });
test("forwarded listings accept equivalent date formats and reject inconsistent dates",()=>{
  const at = Date.parse("2026-12-31T12:48:23+07:00");
  const departure = Date.parse("2026-12-31T15:00:00+07:00");
  const dates = ["31 ого","31","31-го","31 ое","31 - ого","31.12","31.12.26","31 декабря","31/12","31-12","31.12.2026","31 . 12 . 2026","31-го декабря","31го","31 декабря!",
    "31.12.26г.","31-12-2026","31.12.26 г.","31 декабря 2026 года","31.12.2026г","31.12.2026 г."];
  for(const date of dates){
    const text = "Сегодня "+date+" Увезу в Кызыл из Красноярска. Выезд 15:00-17:00 89230000000";
    const post = {...message(text),at,forwarded:true};
    assert.equal(publishableListing(post,at)?.start,departure,date);
    assert.equal(publishableListing(post,departure),undefined,date);
  }
  for(const date of ["30 ого","30/12","31.12.25г.","31-12-2025"]){
    const text = "Сегодня "+date+" Увезу в Кызыл из Красноярска. Выезд 15:00-17:00 89230000000";
    assert.equal(publishableListing({...message(text),at,forwarded:true},at),undefined,date);
  }
});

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

test("short routes, a date with a trailing period and a separate return trip",()=>{
  const at = Date.parse("2026-12-31T10:00:00+07:00");
  const checked = Date.parse("2026-12-31T11:28:10+07:00");
  const offers = [
    ["Завтра 1-го Января утром увезу из Абакана Кызыл Выезд 6-7ч", "Абакан → Кызыл", "2027-01-01T06:00:00"],
    ["Сегодня из Кызыла нужны пассажиры до Абакана, 12 часов дня.", "Кызыл → Абакан", "2026-12-31T12:00:00"],
    ["01.01.27. Утром из Кызыла Красноярск Нужны пассажиры", "Кызыл → Красноярск", "2027-01-01T00:00:00"],
  ];
  for (const [text,route,start] of offers) {
    const post = {...message(text+" 89230000000"),at};
    const trip = publishableListing(post,checked);
    assert.equal(trip?.route,route,text);
    assert.equal(trip?.start,Date.parse(start+"+07:00"));
    assert.equal(publishableListing(post,tripDeadline(trip!)),undefined);
  }
  const incomplete = {...message("Завтра 1-го января увезу в Кызыл 89230000000"),at};
  assert.equal(publishableListing(incomplete,checked),undefined);
  const three = {...message("Сегодня еду из Красноярска от ТЦ Планета в 14:00-15:00 ч. до Абакана, Минусинска. Возьму попутчиков. 1.01.27 еду с Минусинска до Красноярска в 07:30 89230000000"),at};
  assert.equal(publishableListing(three,checked)?.route,"Красноярск → Абакан → Минусинск");
  assert.equal(publishableListing(three,Date.parse("2026-12-31T14:00:00+07:00")),undefined);
  const via = {...message("Сегодня еду из Красноярска через Абакан в Минусинск в 15:00. Есть места 89230000000"),at};
  assert.equal(publishableListing(via,checked)?.route,"Красноярск → Абакан → Минусинск");
  const arrows = {...message("Красноярск → Абакан → Минусинск 89230000000"),at};
  assert.equal(publishableListing(arrows,checked)?.route,"Красноярск → Абакан → Минусинск");
  const trailer = {...message("Кто сможет привезти в Абакан из Красноярска прицеп легковой 89230000000"),at};
  assert.equal(publishableListing(trailer,checked)?.route,"Красноярск → Абакан");
  const sorsk = {...message("Сегодня, 31 декабря, в 12час. Абакан-Сорск, 2 свободных места. Назад Сорск-Абакан 1 января 89230000000"),at};
  assert.equal(publishableListing(sorsk,checked)?.route,"Абакан → Сорск");
  const spaced = {...message("Завтра 1 - ого января нужен 1-2 пассажир с Кызыла в Красноярск выезд обязательно 14-15 часов 89230000000"),at};
  assert.equal(publishableListing(spaced,checked)?.start,Date.parse("2027-01-01T14:00:00+07:00"));
  const forwarded = {...message("Сегодня 31 ого Увезу в Кызыл из Красноярска. Выезд 15:00-17:00 89230000000"),at,forwarded:true};
  assert.equal(publishableListing(forwarded,checked)?.start,Date.parse("2026-12-31T15:00:00+07:00"));
  assert.equal(publishableListing({...forwarded,text:forwarded.text.replace("31 ого","30 ого")},checked),undefined);
  const pair = {...message("2-го января нужны пассажиры из Кызыла в Красноярск. Обратно 2-го из Красноярска в Кызыл! 89230000000"),at};
  assert.equal(publishableListing(pair,checked)?.route,"Кызыл → Красноярск");
  for (const text of ["Есть 1 пасс Абакан Кызыл за 1000.", "Кызылдан Абакан че пассажир"]) {
    assert.ok(publishableListing({...message(text+" 89230000000"),at},checked));
  }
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
    "Красноярск - Абакан. Выезд 12:00. Кызыл - Абакан. Выезд 17:00. 89230000000",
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
  const onePoint = "Сегодня 31-ого Увезу в Кызыл на комфортном авто Выезд 10:00-12:00 Встречу с Аэропорта и Жд вокзала";
  const at = Date.parse("2026-12-31T11:02:13+07:00");
  assert.equal(publishableListing({...message(onePoint+" 89230000000"),at,photoCount:1},at),undefined);
  for (const text of ["Пассажир в Абакан", "Пассажир из Кызыла", "Черногорск 2 пассажира 23:00",
    "Из Кызыла в Кызыл пассажир, встречу в Абакане", "Из Кызыла из Абакана нужны пассажиры",
    "В Абакан 1пассажир срочно 1500₽", "Пассажир в Абакан, встреча в Абакане", "Из Кызыла в Кызыл пассажир"]) {
    const reasons:string[]=[];
    assert.equal(publishableListing(message(text+" 89230000000"), now, reason=>reasons.push(reason)), undefined);
    assert.deepEqual(reasons, ["Нет двух точек маршрута"]);
  }
  assert.ok(publishableListing(message("Пассажир в Абакан из Кызыла 89230000000"), now));
});

test("a fresh immediate trip expires after 30 minutes, and yesterday's copy is not today's trip",()=>{
  const at = Date.parse("2026-12-31T11:19:53+07:00");
  const urgent = {...message("Прямо сейчас увезу в Кызыл из Красноярска 89230000000"),at,forwarded:true};
  assert.equal(publishableListing(urgent,at+60000)?.route,"Красноярск → Кызыл");
  assert.equal(publishableListing(urgent,at+1800000),undefined);
  const text = "Из Кызыла в Абакан есть пассажир за 1100 рублей. Телефон 89230000000";
  const first = publishableListing({...message(text),at:at-86400000},at-86400000)!;
  const second = publishableListing({...message(text),at,key:"2"},at)!;
  assert.equal(isRepeat(second,first),false);
  assert.equal(isRepeat(second,{...second,key:"3"}),true);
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
