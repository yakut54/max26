import { createHash } from "node:crypto";
import { normalizeTripDates, travelDate } from "./trip-time.ts";

export type Message = {
  key: string;
  text: string;
  at?: number;
  forwarded: boolean;
  images?: string[];
  photoCount?: number;
  links?: { text: string; href: string }[];
};
export type Trip = {
  key: string;
  originalText?: string;
  route: string;
  start: number;
  end: number;
  fingerprint: string;
  contact: string | null;
  departures?: number[];
  validUntil?: number;
};

export const day = 86400000;
export const offset = 7 * 3600000;
export const midnight = (time: number) =>
  Math.floor((time + offset) / day) * day - offset;
const digest = (text: string) =>
  createHash("sha256").update(text).digest("hex");
const cities: Record<string, string> = {
  кызыл: "Кызыл",
  кызыла: "Кызыл",
  красноярск: "Красноярск",
  красноярска: "Красноярск",
  абакан: "Абакан",
  абакана: "Абакан",
  минусинск: "Минусинск",
  минусинска: "Минусинск",
};
const city = "(кызыл[а]?|красноярск[а]?|абакан[а]?|минусинск[а]?)";
const direction = new RegExp(
  "(?:из|с)\\s+(?:аэропорта\\s+)?" +
    city +
    "\\s+(?:в|до)\\s+" +
    city +
    "(?![а-я])",
  "u",
);
const reversed = new RegExp(
  "(?:в|до)\\s+" +
    city +
    "\\s+(?:из|с)\\s+(?:аэропорта\\s+)?" +
    city +
    "(?![а-я])",
  "u",
);
const arrow = new RegExp(city + "\\s*(?:→|->)\\s*" + city + "(?![а-я])", "u");

export const phoneNumber = /(?:\+?7|8)[\s()-]*(?:\d[\s()-]*){10}(?!\d)/u;

export function tripDeadline(trip: Trip) {
  return trip.validUntil ?? trip.start;
}

export function tripContact(text: string) {
  const phone = text.match(phoneNumber)?.[0];
  return phone ? digest(phone.replace(/\D/g, "").slice(-10)) : null;
}

export function fingerprint(text: string) {
  return digest(
    text
      .toLowerCase()
      .normalize("NFKC")
      .replace(new RegExp(phoneNumber, "gu"), "")
      .replace(/[^\p{L}\p{N}]/gu, ""),
  );
}

export function formatListing(text: string) {
  return text.replace(/^([ \t]*)\u25AB\uFE0F?[ \t]*(?=\S)/gmu, "$1🔹 ");
}

export function parseTrip(
  message: Message,
  now: number,
  onReject?: (reason: string) => void,
): Trip | undefined {
  const reject = (reason: string) => {
    onReject?.(reason);
    return undefined;
  };
  if (message.at === undefined || message.at > now)
    return reject("Дата сообщения неизвестна или в будущем");
  if (now - message.at > day) return reject("Сообщение старше суток");
  const text = normalizeTripDates(
    message.text
      .toLowerCase()
      .normalize("NFKC")
      .replace(/[–—−]/g, "-")
      .replace(/\s+/g, " "),
  );
  if (
    !/пассажир|попутчик|свободн[а-я]* мест|места есть|выезжаю|забираю с аэропорта/u.test(
      text,
    ) ||
    /https?:|рекламный баннер|подпишитесь/u.test(text)
  )
    return reject("Другая тема или реклама");
  const direct = text.match(direction) ?? text.match(arrow);
  const route = direct ?? text.match(reversed);
  if (!route || cities[route[1]] === cities[route[2]])
    return reject("Нет двух точек маршрута");
  const extra =
    direct &&
    text
      .slice(route.index! + route[0].length)
      .match(
        /^(?:\s*,\s*(?:минусинск|черногорск|абакан|кызыл|красноярск)(?![а-я]))+/u,
      )?.[0];
  const locations =
    text.match(new RegExp("(?<![а-я])" + city + "(?![а-я])", "gu")) ?? [];
  if (
    !extra &&
    new Set(locations.map((location) => cities[location])).size !== 2
  )
    return reject("Неоднозначный маршрут");
  const origin = cities[route[direct ? 1 : 2]];
  const destination =
    cities[route[direct ? 2 : 1]] +
    (extra
      ? extra.replace(
          /,\s*([а-я]+)/gu,
          (_, name) =>
            ", " + (cities[name] ?? name[0].toUpperCase() + name.slice(1)),
        )
      : "");
  const date = travelDate(text, message);
  if (date === undefined) return reject("Неясная дата выезда");
  const clockText = text.replace(/(\d{1,2})\.(\d{2})(?!\d)/g, "$1:$2");
  const time = clockText.match(
    /(?:выезд\s*(?:в|с)?\s*|(?:^|\s)(?:в|с)\s+)(\d{1,2})(?::(\d{2}))?(?:\s*(?:-|до)\s*(\d{1,2})(?::(\d{2}))?)?\s*(?:ч(?:ас(?:а|ов)?)?\.?|(?=\s|$|[!,.]))/u,
  );
  const interval = clockText.match(
    /(?:^|\s)(\d{1,2}):(\d{2})\s*-\s*(\d{1,2}):(\d{2})/u,
  );
  const range =
    interval && (!time || interval.index! < time.index!) ? interval : time;
  if (!range || (!range[2] && !range[3] && !range[0].includes("ч")))
    return reject("Неясное время выезда");
  const extraTime = clockText
    .slice(range.index! + range[0].length)
    .match(/^\s*(\d{1,2}):(\d{2})(?!\d)/u);
  if (
    !extraTime &&
    /^\s*\d{1,2}\s*ч/u.test(clockText.slice(range.index! + range[0].length))
  )
    return reject("Неоднозначное время выезда");
  const startHour = Number(range[1]),
    endHour = Number(range[3] ?? range[1]);
  const startMinute = Number(range[2] ?? 0),
    endMinute = Number(range[4] ?? range[2] ?? 0);
  if (startHour > 23 || endHour > 23 || startMinute > 59 || endMinute > 59)
    return reject("Неверное время выезда");
  const start = date + (startHour * 60 + startMinute) * 60000;
  const end = date + (endHour * 60 + endMinute) * 60000;
  if (start <= now) return reject("Время выезда прошло");
  if (end < start) return reject("Неверный интервал выезда");
  const departures = [start];
  if (extraTime) {
    const hour = Number(extraTime[1]),
      minute = Number(extraTime[2]);
    if (hour > 23 || minute > 59)
      return reject("Неверное время второго выезда");
    const next = date + (hour * 60 + minute) * 60000;
    if (next <= start) return reject("Неверный порядок выездов");
    departures.push(next);
  }
  return {
    key: message.key,
    route: origin + " → " + destination,
    start,
    end,
    departures,
    fingerprint: fingerprint(message.text),
    contact: tripContact(text),
  };
}

export function isRepeat(trip: Trip, previous: Trip) {
  if (trip.key === previous.key) return true;
  if (midnight(trip.start) !== midnight(previous.start)) return false;
  if (trip.fingerprint === previous.fingerprint) return true;
  if (trip.route !== previous.route) return false;
  if (trip.contact && previous.contact)
    return trip.contact === previous.contact;
  return trip.start <= previous.end && previous.start <= trip.end;
}
export const defaultMessageLimit = 25;
export function selectTrip(
  messages: Message[],
  previous: Trip[],
  now: number,
  requireImage = false,
  limit = defaultMessageLimit,
) {
  for (const message of messages.slice(-limit).reverse()) {
    if (requireImage && !(message.photoCount ?? message.images?.length))
      continue;
    const trip = parseTrip(message, now);
    if (trip && !previous.some((item) => isRepeat(trip, item))) return trip;
  }
}
