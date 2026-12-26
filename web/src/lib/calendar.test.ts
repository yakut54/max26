import { test } from "node:test";
import assert from "node:assert/strict";
import {
  addMonths,
  civil,
  dateLabel,
  dayFrom,
  dayOf,
  daysInMonth,
  minuteOf,
  moment,
  monthEdge,
  monthGrid,
  nextDay,
  yearRange,
} from "./calendar.ts";

test("days and minutes follow Novosibirsk time, also around the midnight", () => {
  const evening = Date.parse("2026-12-26T23:30:00+07:00");
  assert.equal(dayOf(evening), dayFrom(2026, 12, 26));
  assert.equal(minuteOf(evening), 1410);
  const night = Date.parse("2026-12-27T00:15:00+07:00");
  assert.equal(dayOf(night), dayFrom(2026, 12, 27));
  assert.equal(minuteOf(night), 15);
  // 17:00 UTC is already the next day in Novosibirsk.
  assert.equal(dayOf(Date.parse("2026-12-26T17:00:00Z")), dayFrom(2026, 12, 27));
  assert.equal(dayOf(Date.parse("2026-12-26T16:59:00Z")), dayFrom(2026, 12, 26));
  assert.equal(moment(dayFrom(2026, 12, 27), 15), night);
});

test("calendar dates and month lengths", () => {
  assert.deepEqual(civil(dayFrom(2026, 12, 26)), { year: 2026, month: 12, date: 26 });
  assert.equal(dateLabel(dayFrom(2026, 12, 26)), "26.12.2026");
  assert.equal(dateLabel(dayFrom(2027, 1, 5)), "05.01.2027");
  assert.equal(daysInMonth(2026, 2), 28);
  assert.equal(daysInMonth(2028, 2), 29);
  assert.equal(daysInMonth(2026, 12), 31);
});

test("the month grid starts on Monday and has six weeks", () => {
  // 1 December 2026 is a Tuesday.
  const grid = monthGrid(2026, 12);
  assert.equal(grid.length, 42);
  assert.equal(grid[0], dayFrom(2026, 11, 30));
  assert.equal(grid[1], dayFrom(2026, 12, 1));
  assert.equal(grid.at(-1), dayFrom(2027, 1, 10));
  // February 2027 starts on a Monday.
  assert.equal(monthGrid(2027, 2)[0], dayFrom(2027, 2, 1));
});

test("adding months keeps the day of the month or takes the last day", () => {
  assert.equal(addMonths(dayFrom(2026, 12, 15), 1), dayFrom(2027, 1, 15));
  assert.equal(addMonths(dayFrom(2027, 1, 31), 1), dayFrom(2027, 2, 28));
  assert.equal(addMonths(dayFrom(2028, 1, 31), 1), dayFrom(2028, 2, 29));
  assert.equal(addMonths(dayFrom(2027, 1, 10), -1), dayFrom(2026, 12, 10));
  assert.equal(addMonths(dayFrom(2027, 3, 15), -3), dayFrom(2026, 12, 15));
});

test("day navigation skips blocked days and reports empty months", () => {
  const secondHalf = (day: number) => civil(day).date >= 15;
  assert.equal(nextDay(dayFrom(2026, 12, 13), 1, secondHalf, 40), dayFrom(2026, 12, 15));
  // A week back from 13 January is 6 January (blocked), two weeks back is 30 December.
  assert.equal(nextDay(dayFrom(2027, 1, 13), -7, secondHalf, 10), dayFrom(2026, 12, 30));
  const start = dayFrom(2026, 12, 13);
  assert.equal(nextDay(start, 1, () => false, 5), start);
  assert.equal(monthEdge(2026, 12, false, secondHalf), dayFrom(2026, 12, 15));
  assert.equal(monthEdge(2026, 12, true, secondHalf), dayFrom(2026, 12, 31));
  assert.equal(monthEdge(2026, 12, false, () => false), undefined);
});

test("the year selector offers years around the view and respects the allowed range", () => {
  assert.deepEqual(yearRange(2026), [2025, 2026, 2027, 2028, 2029, 2030, 2031, 2032]);
  const min = Date.parse("2030-06-01T00:00:00+07:00"), max = Date.parse("2035-01-01T00:00:00+07:00");
  // The viewed year always has an option, so the range reaches it from the allowed years.
  assert.equal(yearRange(2026, min)[0], 2025);
  assert.ok(yearRange(2026, min).includes(2030));
  assert.equal(yearRange(2026, min, max).at(-1), 2035);
});
