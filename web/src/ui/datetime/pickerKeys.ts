import { type KeyboardEvent } from "react";
import { nextEnabled } from "../../lib/time.ts";
import { addMonths, moment, monthEdge, nextDay } from "../../lib/calendar.ts";
import type { DateTimePickerProps } from "./DateTimePicker.tsx";
import type { useDateTimePicker } from "./useDateTimePicker.ts";

type Part = "hours" | "minutes";
// About two years: how far the keyboard search for an allowed day may go.
const daySearch = 800;
const arrows = ["ArrowDown", "ArrowUp", "Home", "End"];

export function pickerKeys(props:DateTimePickerProps, state:ReturnType<typeof useDateTimePicker>) {
  const {dateOnly,open,monthOf,view,setView,cursor,setCursor,popover,day,hour,minute,dayAllowed,hourAllowed,minuteAllowed,close,commit,show,panel,hoursList,minutesList}=state;
  const onTriggerKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    const opens =
      event.key === "Enter" ||
      event.key === " " ||
      arrows.includes(event.key) ||
      event.key === "ArrowLeft" ||
      event.key === "ArrowRight";
    if (!opens) return;
    event.preventDefault();
    popover.expectClick();
    if (open) close();
    else show();
  };

  const onGridKeyDown = (event: KeyboardEvent<HTMLTableElement>) => {
    const moves: Record<string, () => number> = {
      ArrowLeft: () => nextDay(cursor, -1, dayAllowed, daySearch),
      ArrowRight: () => nextDay(cursor, 1, dayAllowed, daySearch),
      ArrowUp: () => nextDay(cursor, -7, dayAllowed, 120),
      ArrowDown: () => nextDay(cursor, 7, dayAllowed, 120),
      PageUp: () => nextDay(addMonths(cursor, -1), -1, dayAllowed, daySearch),
      PageDown: () => nextDay(addMonths(cursor, 1), 1, dayAllowed, daySearch),
      Home: () => monthEdge(view.year, view.month, false, dayAllowed) ?? cursor,
      End: () => monthEdge(view.year, view.month, true, dayAllowed) ?? cursor,
    };
    const move = moves[event.key];
    if (move) {
      event.preventDefault();
      const next = move();
      if (dateOnly) {
        setCursor(next);
        setView(monthOf(next));
      } else commit(next, hour, minute);
      return;
    }
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      if (dateOnly && dayAllowed(cursor)) props.onChange(moment(cursor, 0));
      close();
    }
  };

  const onColumnKeyDown = (
    event: KeyboardEvent<HTMLDivElement>,
    part: Part,
  ) => {
    // Left and right move the focus between the two columns.
    if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
      event.preventDefault();
      (part === "hours" ? minutesList : hoursList).current?.focus();
      return;
    }
    if (arrows.includes(event.key)) {
      event.preventDefault();
      const count = part === "hours" ? 24 : 60;
      const isAllowed = part === "hours" ? hourAllowed : minuteAllowed;
      const current = part === "hours" ? hour : minute;
      const next = event.key === "Home"
        ? nextEnabled(count, -1, 1, isAllowed)
        : event.key === "End"
          ? nextEnabled(count, count, -1, isAllowed)
          : nextEnabled(count, current, event.key === "ArrowDown" ? 1 : -1, isAllowed);
      commit(day, part === "hours" ? next : hour, part === "minutes" ? next : minute);
      return;
    }
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      close();
    }
  };

  const onPanelKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === "Escape") {
      // The panel closes itself, so the browser light dismiss does not take the focus away.
      event.preventDefault();
      close();
      return;
    }
    if (event.key !== "Tab") return;
    // Tab and Shift+Tab stay inside the panel while it is open.
    const items = Array.from(
      panel.current?.querySelectorAll<HTMLElement>("button:not([disabled]),[tabindex='0']") ?? [],
    );
    const first = items[0], last = items.at(-1);
    const active = document.activeElement;
    if (event.shiftKey && active === first) {
      event.preventDefault();
      last?.focus();
    } else if (!event.shiftKey && active === last) {
      event.preventDefault();
      first?.focus();
    }
  };

  return {onTriggerKeyDown,onGridKeyDown,onColumnKeyDown,onPanelKeyDown};
}
