import {
  day, fingerprint, midnight, parseTrip, phoneNumber, tripContact,
  type Message, type Trip,
} from "./passenger.ts";
import { listingRoute } from "./listing-route.ts";
import { travelDate } from "./trip-time.ts";

// The original message stays intact. Only the search text loses decorations.
function searchText(text: string) {
  return text.toLowerCase().normalize("NFKC")
    .replace(/\ufe0f/gu, "")
    .replace(/[–—−]/gu, "-")
    .replace(/(\d{1,2})\s*-\s*(ого|го)(?![а-яё])/gu, "$1-$2")
    .replace(/(?<![а-яё])пасс(?![а-яё])/gu, "пассажир")
    .replace(/(?<![а-яё])кызылдан\s+абакан\s*че(?![а-яё])/gu, "из кызыла в абакан")
    .replace(/(?<![а-яё])абакандан\s+кызыл\s*че(?![а-яё])/gu, "из абакана в кызыл")
    .replace(/\s*➡\s*(?=в\s)/gu, " ")
    .replace(/\s+/gu, " ");
}

function departureTimes(text: string, date: number) {
  const clock = text.replace(new RegExp(phoneNumber, "gu"), " ")
    .replace(/\b\d{1,2}\.\d{2}(?:\.\d{2,4})?\b/gu, value =>
      /^\d{1,2}\.\d{2}$/u.test(value) && /ежедневн/u.test(text) ? value.replace(".", ":") : " ")
    .replace(/\b\d{1,2}:\d{2}(?=\s+емельянов)/gu, " ")
    .replace(/(\d{1,2})-(\d{1,2})(?=\s+утра)/gu, (_, a, b) => Math.min(a, b) + "-" + Math.max(a, b));
  const times: number[] = [];
  const pattern = /(?:^|[^\d])(\d{1,2})(?::(\d{2}))?(?:\s*(?:-|до)\s*(\d{1,2})(?::(\d{2}))?)?(?=\s*(?:ч|утра|вечера)|\s|$|[.,!])/gu;
  for (const match of clock.matchAll(pattern)) {
    const [raw, hour, minute, finish, endMinute] = match;
    const context = clock.slice(0, match.index + 1);
    const tail = clock.slice(match.index + raw.length);
    if (/^\s*(?:пассажир|попутчик|мест)/u.test(tail)) continue;
    if (!minute && !finish && !/^\s*(?:ч|утра|вечера)/u.test(tail) &&
        !/(?:в|с|до|выезд)\s*$/u.test(context)) continue;
    const start = Number(hour) * 60 + Number(minute ?? 0);
    const end = Number(finish ?? hour) * 60 + Number(endMinute ?? minute ?? 0);
    if (Number(hour) > 23 || Number(finish) > 23 || Number(minute) > 59 ||
        Number(endMinute) > 59 || end < start) return;
    times.push(date + start * 60000);
  }
  return times;
}

export function parseListing(message: Message, now: number, reject?: (reason: string) => void): Trip | undefined {
  const fail = (reason: string) => { reject?.(reason); return undefined; };
  if (message.at === undefined || message.at > now || now - message.at > day)
    return fail("Дата сообщения неизвестна или в будущем");
  const fullText = searchText(message.text);
  if (/https?:|рекламный баннер|подпишитесь/u.test(fullText)) return fail("Другая тема или реклама");
  if (/вчера/u.test(fullText)) return fail("Время выезда прошло");
  if (/ежедневные\s+рейсы|транспортная компания|расписание\s+(?:рейсов|выездов)/u.test(fullText))
    return fail("Расписание нескольких рейсов перевозчика");
  const daily = /ежедневно|ежедневные|выезды из:/u.test(fullText);
  const departures = fullText.match(/(?:выезд(?:ы|а)?|отправление)\s*(?:в|с|:)?\s*\d{1,2}(?::\d{2})?/gu);
  if ((departures?.length ?? 0) > 1) return fail("Расписание нескольких рейсов перевозчика");
  const clocks = fullText.match(/\d{1,2}[:.]\d{2}(?!\d)/gu) ?? [];
  if (daily && (clocks.length > 2 || /\d{1,2}[:.]\d{2}\s*[|;,]\s*\d{1,2}[:.]\d{2}/u.test(fullText)))
    return fail("Расписание нескольких рейсов перевозчика");
  const text = daily ? fullText : fullText.split(/\s+(?:обратно|назад)\s+|\s+(?=\d{1,2}\.\d{2}\.\d{2,4}\s+еду\s+(?:из|с)\s+)/u, 1)[0];
  let reason = "";
  const standard = parseTrip({ ...message, text }, now, value => { reason = value; });
  if (standard) return { ...standard, fingerprint: fingerprint(message.text) };
  const via = reason === "Неоднозначный маршрут" && /\sчерез\s+[^.]+?\s(?:в|до)\s/u.test(text);
  if (reason.includes("прошло") || reason.includes("Неверн") || (reason.includes("Неоднозначн") && !via))
    return fail(reason);
  const route = listingRoute(text);
  if (!route) return fail("Нет двух точек маршрута");
  const request = /кто .*едет|нужн[оыа] .*мест|надо уехать|ищу .*машин/u.test(text);
  const cargo = /привезти|перевезти|доставить|отправить/u.test(text) && /прицеп|груз|посылк/u.test(text);
  if (!daily && !request && !cargo && !/пассажи|попутчик|увезу|выезд|рейс|уеду|еду|аэропорт|места|машина|посылки|→/u.test(text))
    return fail("Другая тема или реклама");
  const urgent = /срочно|прямо сейчас|выезд сразу|сразу увезу/u.test(text);
  const date = daily ? midnight(now) : travelDate(text, message);
  const missingDate = /завтра|сегодня|\d{1,2}\.\d{2}|\d{1,2}[- ]го/u.test(text);
  if (date === undefined && (missingDate || (message.forwarded && !urgent)))
    return fail("Неясная дата выезда");
  const serviceDay = date ?? midnight(message.at);
  const times = departureTimes(text, serviceDay);
  if (!times) return fail("Неверное время выезда");
  // A dated offer is published as a whole, including its first departure.
  if (!daily && times.some(time => time <= now)) return fail("Время выезда прошло");
  const future = times.filter(time => time > now).sort((a, b) => a - b);
  const minutes = text.match(/через\s+(\d{1,2})\s*мин/u);
  let validUntil = future[0] ?? serviceDay + day;
  if (daily) validUntil = message.at + day;
  else if (minutes) validUntil = message.at + Number(minutes[1]) * 60000;
  else if (urgent && !future.length) validUntil = message.at + 30 * 60000;
  if (validUntil <= now) return fail("Время выезда прошло");
  return {
    key: message.key, route, start: future[0] ?? serviceDay, end: future.at(-1) ?? serviceDay,
    validUntil, fingerprint: fingerprint(message.text), contact: tripContact(text),
  };
}

export function publishableListing(message: Message, now: number, reject?: (reason:string)=>void) {
  const trip = parseListing(message, now, reject);
  if (!trip) return;
  const visible = message.text.normalize("NFKC").replace(/[–—−]/gu, "-");
  const number = visible.match(/(?<!\d)(?:\+?7|8)[ \t()-]*[3489](?:[ \t()-]*\d){9}(?!\d)/u);
  const contact = number && tripContact(number[0]);
  if (!contact) {
    reject?.("Нет телефона в тексте");
    return;
  }
  return {...trip, contact};
}
