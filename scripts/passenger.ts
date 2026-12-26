import { createHash } from "node:crypto";

export type Message = { key: string; text: string; at?: number; forwarded: boolean };
export type Trip = {
  key: string;
  route: string;
  start: number;
  end: number;
  fingerprint: string;
  contact: string | null;
};

const day = 86400000;
const offset = 7 * 3600000;
const midnight = (time: number) => Math.floor((time + offset) / day) * day - offset;
const digest = (text: string) => createHash("sha256").update(text).digest("hex");
const months = ["января","февраля","марта","апреля","мая","июня","июля","августа","сентября","октября","ноября","декабря"];
const cities: Record<string, string> = {
  кызыл: "Кызыл", кызыла: "Кызыл", красноярск: "Красноярск", красноярска: "Красноярск",
  абакан: "Абакан", абакана: "Абакан", минусинск: "Минусинск", минусинска: "Минусинск",
};
const city = "(кызыл[а]?|красноярск[а]?|абакан[а]?|минусинск[а]?)";
const direction = new RegExp("(?:из|с)\\s+(?:аэропорта\\s+)?" + city + "\\s+(?:в|до)\\s+" + city + "(?![а-я])", "u");
const reversed = new RegExp("(?:в|до)\\s+" + city + "\\s+(?:из|с)\\s+(?:аэропорта\\s+)?" + city + "(?![а-я])", "u");
const arrow = new RegExp(city + "\\s*(?:→|->)\\s*" + city + "(?![а-я])", "u");

export function fingerprint(text: string) {
  return digest(text.toLowerCase().normalize("NFKC").replace(/[^\p{L}\p{N}]/gu, ""));
}

// MAX can omit the date separator from a virtualized list. Validate the timestamp
// encoded in the message key against the visible clock before using it.
export function messageTime(key: string, clock: string, now: number) {
  if (!/^\d{18}$/.test(key)) return;
  const time = Number(BigInt(key) >> 16n);
  if (time > now || now - time > day) return;
  const value = clock.trim().match(/^(\d{1,2}):(\d{2})(?:\s*(AM|PM))?$/i);
  if (!value) return;
  const hour = value[3] ? Number(value[1]) % 12 + (value[3].toUpperCase() === "PM" ? 12 : 0) : Number(value[1]);
  const local = new Date(time + offset);
  if (local.getUTCHours() === hour && local.getUTCMinutes() === Number(value[2])) return time;
}

function travelDate(text: string, message: Message) {
  if (message.at === undefined) return;
  const base = midnight(message.at);
  const relative = text.match(/послезавтра|завтра|сегодня/u)?.[0];
  const days = relative === "послезавтра" ? 2 : relative === "завтра" ? 1 : 0;
  const explicit = text.match(/(?:^|\s)(\d{1,2})(?:-?(?:го|ое|ого|е))?(?:\s+)(января|февраля|марта|апреля|мая|июня|июля|августа|сентября|октября|ноября|декабря)/u);
  const number = explicit?.[1] ?? text.match(/(?:^|\s)(\d{1,2})-?(?:го|ое|ого|е)(?![а-я])/u)?.[1];
  if (!number && (!relative || message.forwarded)) return;
  const date = base + days * day;
  if (number) {
    const match = (time: number) => {
      const local = new Date(time + offset);
      return local.getUTCDate() === Number(number) && (!explicit || local.getUTCMonth() === months.indexOf(explicit[2]));
    };
    if (relative) return match(date) ? date : undefined;
    for (let i = 0; i <= 7; i++) if (match(base + i * day)) return base + i * day;
    return;
  }
  return date;
}

export function parseTrip(message: Message, now: number): Trip | undefined {
  if (message.at === undefined || message.at > now || now - message.at > day) return;
  const text = message.text.toLowerCase().normalize("NFKC").replace(/[–—−]/g, "-").replace(/\s+/g, " ");
  if (!/пассажир|попутчик|свободн\w* мест|места есть/u.test(text) || /https?:|рекламный баннер|подпишитесь/u.test(text)) return;
  const direct = text.match(direction) ?? text.match(arrow);
  const route = direct ?? text.match(reversed);
  if (!route || route[1] === route[2]) return;
  const locations = text.match(new RegExp("(?<![а-я])" + city + "(?![а-я])", "gu")) ?? [];
  if (new Set(locations.map(location => cities[location])).size !== 2) return;
  const origin = cities[route[direct ? 1 : 2]];
  const destination = cities[route[direct ? 2 : 1]];
  const date = travelDate(text, message);
  if (date === undefined) return;
  const time = text.match(/(?:выезд\s*(?:в|с)?\s*|(?:^|\s)(?:в|с)\s+)(\d{1,2})(?::(\d{2}))?(?:\s*(?:-|до)\s*(\d{1,2})(?::(\d{2}))?)?\s*(?:ч(?:ас(?:а|ов)?)?\.?|(?=\s|$|[!,.]))/u);
  if (!time || !time[2] && !time[3] && !time[0].includes("ч")) return;
  if (/^\s*\d{1,2}(?::\d{2}|\s*ч)/u.test(text.slice(time.index! + time[0].length))) return;
  const startHour = Number(time[1]), endHour = Number(time[3] ?? time[1]);
  const startMinute = Number(time[2] ?? 0), endMinute = Number(time[4] ?? time[2] ?? 0);
  if (startHour > 23 || endHour > 23 || startMinute > 59 || endMinute > 59) return;
  const start = date + (startHour * 60 + startMinute) * 60000;
  const end = date + (endHour * 60 + endMinute) * 60000;
  if (start <= now || end < start) return;
  const phone = text.match(/(?:\+?7|8)[\s()-]*(?:\d[\s()-]*){10}(?!\d)/u)?.[0];
  return { key: message.key, route: origin + " → " + destination, start, end,
    fingerprint: fingerprint(message.text), contact: phone ? digest(phone.replace(/\D/g, "").slice(-10)) : null };
}

export function isRepeat(trip: Trip, previous: Trip) {
  if (trip.key === previous.key || trip.fingerprint === previous.fingerprint) return true;
  if (trip.route !== previous.route || midnight(trip.start) !== midnight(previous.start)) return false;
  if (trip.contact && previous.contact) return trip.contact === previous.contact;
  return trip.start <= previous.end && previous.start <= trip.end;
}

export function selectTrip(messages: Message[], previous: Trip[], now: number) {
  for (const message of messages.slice(-10).reverse()) {
    const trip = parseTrip(message, now);
    if (trip && !previous.some(item => isRepeat(trip, item))) return trip;
  }
}
