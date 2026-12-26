// Calendar helpers. A day is its number since the epoch, counted in Novosibirsk time (UTC+7).

export const dayMs = 86400000;
const offset = 7 * 3600000;
const pad = (value: number) => String(value).padStart(2, "0");

export const monthNames = [
  "Январь", "Февраль", "Март", "Апрель", "Май", "Июнь",
  "Июль", "Август", "Сентябрь", "Октябрь", "Ноябрь", "Декабрь",
];
export const weekdayNames = ["Пн", "Вт", "Ср", "Чт", "Пт", "Сб", "Вс"];

// Day of a Unix timestamp.
export function dayOf(ms: number) {
  return Math.floor((ms + offset) / dayMs);
}

// Minute of the Novosibirsk day for a Unix timestamp.
export function minuteOf(ms: number) {
  return Math.floor(((ms + offset) % dayMs) / 60000);
}

// Unix timestamp of a minute of a day.
export function moment(day: number, minute: number) {
  return day * dayMs - offset + minute * 60000;
}

// Calendar date of a day.
export function civil(day: number) {
  const date = new Date(day * dayMs);
  return { year: date.getUTCFullYear(), month: date.getUTCMonth() + 1, date: date.getUTCDate() };
}

export function dayFrom(year: number, month: number, date: number) {
  return Date.UTC(year, month - 1, date) / dayMs;
}

export function daysInMonth(year: number, month: number) {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

// Day of the week with Monday first.
const weekday = (day: number) => (new Date(day * dayMs).getUTCDay() + 6) % 7;

// Six weeks of the month, starting from the Monday on or before its first day.
export function monthGrid(year: number, month: number) {
  const first = dayFrom(year, month, 1);
  const start = first - weekday(first);
  return Array.from({ length: 42 }, (_, index) => start + index);
}

// The same day of another month, or its last day when that month is shorter.
export function addMonths(day: number, delta: number) {
  const { year, month, date } = civil(day);
  const target = new Date(Date.UTC(year, month - 1 + delta, 1));
  const targetYear = target.getUTCFullYear(), targetMonth = target.getUTCMonth() + 1;
  return dayFrom(targetYear, targetMonth, Math.min(date, daysInMonth(targetYear, targetMonth)));
}

// DD.MM.YYYY
export function dateLabel(day: number) {
  const { year, month, date } = civil(day);
  return pad(date) + "." + pad(month) + "." + year;
}

// First or last allowed day of the month; undefined when the month has none.
export function monthEdge(year: number, month: number, last: boolean, allowed: (day: number) => boolean) {
  const count = daysInMonth(year, month);
  for (let index = 0; index < count; index++) {
    const day = dayFrom(year, month, last ? count - index : index + 1);
    if (allowed(day)) return day;
  }
  return undefined;
}

// Next allowed day from "from" in the direction of step, at most "limit" steps away. Returns "from"
// when there is none.
export function nextDay(from: number, step: number, allowed: (day: number) => boolean, limit: number) {
  for (let index = 1; index <= limit; index++) {
    const day = from + step * index;
    if (allowed(day)) return day;
  }
  return from;
}

// Years for the year selector: around the viewed one and inside the allowed ones.
export function yearRange(view: number, min?: number, max?: number) {
  const first = Math.min(view - 1, min === undefined ? Infinity : civil(dayOf(min)).year);
  const last = Math.max(view + 6, max === undefined ? -Infinity : civil(dayOf(max)).year);
  const years: number[] = [];
  for (let year = Math.max(1970, first); year <= Math.min(9999, last); year++) years.push(year);
  return years;
}
