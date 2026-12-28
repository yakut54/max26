import { useEffect, useId, useRef, useState } from "react";
import { clamp, minutesInDay } from "../../lib/time.ts";
import { civil, dayOf, minuteOf, moment } from "../../lib/calendar.ts";
import { useAnchoredPopover } from "../popover.ts";
import type { DateTimePickerProps } from "./DateTimePicker.tsx";

export function useDateTimePicker(props:DateTimePickerProps) {
  const {kind="time", min, max, exclude}=props;
  const id = useId();
  const datetime = kind === "datetime";
  const dateOnly = props.kind === "date";
  const hasCalendar = kind !== "time";
  const value = props.value ?? Date.now();
  const root = useRef<HTMLDivElement>(null);
  const control = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const hoursList = useRef<HTMLDivElement>(null);
  const minutesList = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  // The month on screen and the day in focus. Arrow keys move the focus and select the day at once;
  // the header moves the focus to another month without a change.
  // The month on screen: year and month of a day.
  const monthOf = (atDay: number) => {
    const { year, month } = civil(atDay);
    return { year, month };
  };
  const [view, setView] = useState(() => monthOf(dayOf(value)));
  const [cursor, setCursor] = useState(() => dayOf(value));
  const popover = useAnchoredPopover(open, control, panel, root, () => setOpen(false), !dateOnly);

  const day = datetime ? cursor : 0;
  const hour = datetime ? Math.floor(minuteOf(value) / 60) : Math.floor(value / 60);
  const minute = datetime ? minuteOf(value) % 60 : value % 60;
  const selectedDay = props.value === undefined ? undefined : dayOf(value);

  // "at" builds the value of the picker from a day and a minute of it.
  const at = (atDay: number, minuteOfDay: number) =>
    datetime ? moment(atDay, minuteOfDay) : minuteOfDay;
  const allowed = (candidate: number) =>
    datetime
      ? (min === undefined || candidate >= min) &&
        (max === undefined || candidate <= max)
      : candidate !== exclude;
  // A day is allowed when at least one of its minutes is.
  const dayAllowed = (atDay: number) =>
    (min === undefined || moment(atDay, minutesInDay - 1) >= min) &&
    (max === undefined || moment(atDay, 0) <= max);
  const hourAllowed = (index: number) => {
    for (let part = 0; part < 60; part++) {
      if (allowed(at(day, index * 60 + part))) return true;
    }
    return false;
  };
  const minuteAllowed = (index: number) => allowed(at(day, hour * 60 + index));

  const close = () => {
    setOpen(false);
    control.current?.focus();
  };
  const commit = (nextDay: number, nextHour: number, nextMinute: number) => {
    let next = at(nextDay, nextHour * 60 + nextMinute);
    // A value outside the range moves to its edge; an excluded time moves one minute forward.
    if (datetime && !allowed(next)) next = clamp(next, min ?? next, max ?? next);
    else if (next === exclude) next = (next + 1) % minutesInDay;
    props.onChange(next);
    if (datetime) {
      setCursor(dayOf(next));
      setView(monthOf(dayOf(next)));
    }
  };
  const show = () => {
    const initial = selectedDay ?? dayOf(clamp(value, min ?? value, max ?? value));
    setCursor(initial);
    setView(monthOf(initial));
    setOpen(true);
  };

  useEffect(() => {
    if (!open) return;
    // The focus moves into the panel: to the calendar, or to the hours when there is no calendar.
    panel.current?.querySelector<HTMLElement>("[data-autofocus]")?.focus();
  }, [open]);

  useEffect(() => {
    if (!open) return;
    // The selected options of both columns stay visible when the panel opens and after every change.
    for (const list of [hoursList.current, minutesList.current]) {
      const item = list?.querySelector<HTMLElement>('[aria-selected="true"]');
      if (!list || !item) continue;
      const top = item.offsetTop, bottom = top + item.offsetHeight;
      if (top < list.scrollTop) list.scrollTop = top;
      else if (bottom > list.scrollTop + list.clientHeight)
        list.scrollTop = bottom - list.clientHeight;
    }
  }, [open, hour, minute]);

  return {id,datetime,dateOnly,hasCalendar,value,root,control,panel,hoursList,minutesList,open,monthOf,view,setView,cursor,setCursor,popover,day,hour,minute,selectedDay,dayAllowed,hourAllowed,minuteAllowed,close,commit,show};
}
