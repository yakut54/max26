import { test } from "node:test";
import assert from "node:assert/strict";
import { clamp, nextEnabled, timeLabel } from "./time.ts";

test("HH:MM label pads hours and minutes", () => {
  assert.equal(timeLabel(360), "06:00");
  assert.equal(timeLabel(1380), "23:00");
  assert.equal(timeLabel(0), "00:00");
  assert.equal(timeLabel(9 * 60 + 5), "09:05");
});

test("clamping moves a value to the nearest allowed one", () => {
  assert.equal(clamp(495, 390, 1379), 495);
  assert.equal(clamp(375, 390, 1379), 390);
  assert.equal(clamp(1410, 390, 1379), 1379);
});

test("navigation skips blocked options and stops at the edges", () => {
  const workingDay = (index: number) => index >= 8 && index <= 17;
  assert.equal(nextEnabled(24, 9, 1, workingDay), 10);
  assert.equal(nextEnabled(24, 7, 1, workingDay), 8);
  assert.equal(nextEnabled(24, 17, 1, workingDay), 17);
  assert.equal(nextEnabled(24, 8, -1, workingDay), 8);
  assert.equal(nextEnabled(24, -1, 1, workingDay), 8);
  assert.equal(nextEnabled(24, 24, -1, workingDay), 17);
  assert.equal(nextEnabled(24, 5, 1, () => false), 5);
  // The search never wraps around the column.
  const notNoon = (index: number) => index !== 0;
  assert.equal(nextEnabled(60, 1, -1, notNoon), 1);
  assert.equal(nextEnabled(60, 59, 1, notNoon), 59);
});
