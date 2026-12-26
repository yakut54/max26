// Time-of-day helpers. Every value is a count of minutes from midnight.

export const minutesInDay = 1440;

const pad = (value: number) => String(value).padStart(2, "0");

// Renders minutes from midnight as HH:MM.
export function timeLabel(minutes: number) {
  return pad(Math.floor(minutes / 60)) + ":" + pad(minutes % 60);
}

// The nearest value inside the range.
export function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}

// Index of the next allowed option from "from" in the direction of step (+1 or -1). Steps from -1 or
// from the option count search the whole column. Returns "from" when nothing is allowed there.
export function nextEnabled(
  count: number,
  from: number,
  step: number,
  allowed: (index: number) => boolean,
) {
  for (let index = from + step; index >= 0 && index < count; index += step) {
    if (allowed(index)) return index;
  }
  return from;
}
