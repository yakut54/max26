import { type Message, day, offset, midnight } from "./passenger.ts";

const months = [
  "января",
  "февраля",
  "марта",
  "апреля",
  "мая",
  "июня",
  "июля",
  "августа",
  "сентября",
  "октября",
  "ноября",
  "декабря",
];

// MAX can omit the date separator from a virtualized list. Validate the timestamp
// encoded in the message key against the visible clock before using it.
export function messageTime(key: string, clock: string, now: number) {
  if (!/^\d{18}$/.test(key)) return;
  const time = Number(BigInt(key) >> 16n);
  if (time > now || now - time > day) return;
  const value = clock.trim().match(/^(\d{1,2}):(\d{2})(?:\s*(AM|PM))?$/i);
  if (!value) return;
  const hour = value[3]
    ? (Number(value[1]) % 12) + (value[3].toUpperCase() === "PM" ? 12 : 0)
    : Number(value[1]);
  const local = new Date(time + offset);
  if (
    local.getUTCHours() === hour &&
    local.getUTCMinutes() === Number(value[2])
  )
    return time;
}

export function normalizeTripDates(text: string) {
  return text
    .replace(/(\d{1,2})\s*-?\s*(ого|го|ое|е)(?![а-яё])/gu, "$1-$2")
    .replace(/(?<!\d)(\d{1,2})\s*([./-])\s*(0[1-9]|1[0-2])(?:\s*\2\s*(\d{4}|\d{2}))?(?:\s*г\.?)?(?=$|[\s,.!?])/gu,
      (raw,day,separator,month,year) => {
        // A range such as 6-7 or 10-12 is a departure time unless a year is present.
        if (separator === "-" && !year) return raw;
        return day+"."+month+(year ? "."+year : "");
      })
    .replace(/(сегодня|завтра|послезавтра)(?:,?\s+)(\d{1,2})-(0[1-9]|1[0-2])(?=\s|$|[,.!?])/gu, "$1 $2.$3")
    .replace(/(сегодня|завтра|послезавтра),?\s+(\d{1,2})(?=\s+(?:увезу|еду|выезжаю|нужны|утром|вечером|днём|ночью|в\s+\d|из\s|с\s)|$|[,!])/gu,
      "$1 $2-го");
}

export function travelDate(text: string, message: Message) {
  if (message.at === undefined) return;
  const base = midnight(message.at);
  const numeric = text.match(/(?:^|\s)(\d{1,2})\.(0[1-9]|1[0-2])(?:\.(\d{2}|\d{4}))?(?=\s|$|[,!]|\.(?:\s|$))/u);
  if (numeric && !/\d{1,2}\.\d{2}\s*-/u.test(text)) {
    const year = numeric[3] && Number(numeric[3]);
    for (let i = 0; i <= 7; i++) {
      const local = new Date(base + i * day + offset);
      if (local.getUTCDate() === Number(numeric[1]) && local.getUTCMonth() + 1 === Number(numeric[2]) &&
          (!year || year === local.getUTCFullYear() || year === local.getUTCFullYear() % 100))
        return base + i * day;
    }
    return;
  }
  const multiple = text.match(/(\d{1,2}(?:\s*,\s*\d{1,2})+)\s+([а-я]+)/u);
  if (multiple && months.includes(multiple[2])) {
    const days = multiple[1].split(",").map(Number);
    for (let i = 0; i <= 7; i++) {
      const local = new Date(base + i * day + offset);
      if (
        days.includes(local.getUTCDate()) &&
        local.getUTCMonth() === months.indexOf(multiple[2])
      ) {
        return base + i * day;
      }
    }
    return;
  }
  const relative = text.match(/послезавтра|завтра|сегодня/u)?.[0];
  const overnight = relative === "завтра" && message.at - base < 4 * 3600000;
  const days = relative === "послезавтра" ? 2 : relative === "завтра" ? 1 : 0;
  const explicit = text.match(
    /(?:^|\s)(\d{1,2})(?:-?(?:го|ое|ого|е))?(?:\s+)(января|февраля|марта|апреля|мая|июня|июля|августа|сентября|октября|ноября|декабря)/u,
  );
  const number =
    explicit?.[1] ??
    text.match(/(?:^|\s)(\d{1,2})-?(?:го|ое|ого|е)(?![а-я])/u)?.[1];
  if (!number && (!relative || message.forwarded)) return;
  const date = base + (overnight && !number ? 0 : days) * day;
  if (number) {
    const match = (time: number) => {
      const local = new Date(time + offset);
      return (
        local.getUTCDate() === Number(number) &&
        (!explicit || local.getUTCMonth() === months.indexOf(explicit[2]))
      );
    };
    if (overnight && match(base)) return base;
    if (relative) return match(date) ? date : undefined;
    for (let i = 0; i <= 7; i++)
      if (match(base + i * day)) return base + i * day;
    return;
  }
  return date;
}
