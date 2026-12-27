import {
  useEffect,
  useId,
  useRef,
  useState,
  type KeyboardEvent,
} from "react";
import { Button } from "./Button.tsx";
import { Icon } from "./Icon.tsx";
import { Select } from "./Select.tsx";
import { clamp, minutesInDay, nextEnabled, timeLabel } from "../lib/time.ts";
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
  monthNames,
  nextDay,
  weekdayNames,
  yearRange,
} from "../lib/calendar.ts";
import { layered, useAnchoredPopover } from "./popover.ts";
import trigger from "./Select.module.css";
import styles from "./DateTimePicker.module.css";

// Dates use Unix milliseconds in Novosibirsk time. Time alone uses minutes from midnight.
export type DateTimePickerProps = {
  label?: string;
  "aria-label"?: string;
  className?: string;
  disabled?: boolean;
  invalid?: boolean;
  // Note under the control, for example the time zone.
  hint?: string;
  // A missing bound is open.
  min?: number;
  max?: number;
  // "time": the one value that cannot be picked.
  exclude?: number;
} & (
  | { kind: "date"; value?: number; onChange: (value: number | undefined) => void; placeholder?: string }
  | { kind?: "time" | "datetime"; value: number; onChange: (value: number) => void }
);

type Part = "hours" | "minutes";
const pad = (value: number) => String(value).padStart(2, "0");
// About two years: how far the keyboard search for an allowed day may go.
const daySearch = 800;
const arrows = ["ArrowDown", "ArrowUp", "Home", "End"];

// Custom picker of a time of day or of a moment. The panel takes the focus: Tab walks inside it,
// arrows move in the calendar or in the hour and minute columns, Enter and Escape close it. Values
// outside the allowed range stay visible but cannot be picked.
export function DateTimePicker(props: DateTimePickerProps) {
  const {
  kind = "time",
  label,
  "aria-label": ariaLabel,
  className,
  disabled = false,
  invalid = false,
  hint,
  min,
  max,
  exclude,
  } = props;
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

  const shiftMonth = (delta: number) => {
    const next = addMonths(cursor, delta);
    setCursor(next);
    setView(monthOf(next));
  };
  // The header selects a month or a year; the focused day keeps its date or takes the last one.
  const focusDay = (year: number, month: number) => {
    const next = dayFrom(year, month, Math.min(civil(cursor).date, daysInMonth(year, month)));
    setCursor(next);
    setView({ year, month });
  };

  const options = (
    name: Part,
    count: number,
    current: number,
    isAllowed: (index: number) => boolean,
    pick: (index: number) => void,
  ) =>
    Array.from({ length: count }, (_, index) => (
      <div key={index} id={`${id}-${name}-${index}`} role="option"
        aria-selected={index === current} aria-disabled={!isAllowed(index) || undefined}
        className={[styles.option, index === current && styles.selected, !isAllowed(index) && styles.blocked].filter(Boolean).join(" ")}
        onClick={() => { if (isAllowed(index)) pick(index); }}>
        {pad(index)}
      </div>
    ));

  const months = monthNames.map((name, index) => ({ value: String(index + 1), label: name }));
  const years = yearRange(view.year, min, max).map((year) => ({ value: String(year), label: String(year) }));
  // Six rows of seven days.
  const grid = monthGrid(view.year, view.month);
  const weeks = Array.from({ length: 6 }, (_, index) => grid.slice(index * 7, index * 7 + 7));

  return (
    <div ref={root} className={[styles.picker, className].filter(Boolean).join(" ")}>
      {label && <label className={trigger.label} id={id + "-label"} htmlFor={id}>{label}</label>}
      <button ref={control} id={id} type="button" role="combobox" disabled={disabled}
        className={[trigger.trigger, invalid && styles.invalid].filter(Boolean).join(" ")}
        aria-haspopup="dialog" aria-expanded={open} aria-controls={id + "-panel"}
        aria-labelledby={label ? id + "-label" : undefined} aria-label={ariaLabel}
        aria-describedby={hint ? id + "-hint" : undefined} aria-invalid={invalid || undefined}
        onKeyDown={onTriggerKeyDown}
        onKeyUp={(event) => { if (event.key === " ") event.preventDefault(); }}
        onPointerDown={popover.onTriggerPointerDown}
        onClick={() => { if (popover.takeExpectedClick()) return; if (open) close(); else show(); }}>
        <span className={trigger.value} data-placeholder={props.value === undefined || undefined}>
          {props.kind === "date"
            ? selectedDay === undefined ? props.placeholder ?? "Выберите дату" : dateLabel(selectedDay)
            : datetime ? dateLabel(dayOf(value)) + " " + timeLabel(minuteOf(value)) : timeLabel(value)}
        </span>
        <Icon name={hasCalendar ? "calendar" : "clock"} size={16} className={styles.icon} />
      </button>
      {hint && <small id={id + "-hint"} className={styles.hint}>{hint}</small>}
      {(layered || open) && (
        <div ref={panel} id={id + "-panel"} role="dialog" {...(layered ? { popover: "auto" as const } : {})}
          className={[styles.panel, !layered && styles.fallback, dateOnly && styles.dateOnly].filter(Boolean).join(" ")}
          aria-labelledby={label ? id + "-label" : undefined}
          aria-label={label ? undefined : ariaLabel ?? (dateOnly ? "Дата" : datetime ? "Дата и время" : "Время")}
          onKeyDown={onPanelKeyDown}>
          {hasCalendar && (
            <div className={styles.calendar}>
              <div className={styles.header}>
                <Button variant="ghost" size="sm" className={styles.nav} aria-label="Предыдущий месяц"
                  icon={<Icon name="arrow-left" size={16} />} onClick={() => shiftMonth(-1)} />
                <Select aria-label="Месяц" className={styles.month} value={String(view.month)} options={months}
                  onChange={(text) => focusDay(view.year, Number(text))} />
                <Select aria-label="Год" className={styles.year} value={String(view.year)} options={years}
                  onChange={(text) => focusDay(Number(text), view.month)} />
                <Button variant="ghost" size="sm" className={styles.nav} aria-label="Следующий месяц"
                  icon={<Icon name="arrow-right" size={16} />} onClick={() => shiftMonth(1)} />
              </div>
              <table role="grid" tabIndex={0} data-autofocus className={styles.grid}
                aria-label={monthNames[view.month - 1] + " " + view.year}
                aria-activedescendant={`${id}-day-${cursor}`}
                onKeyDown={onGridKeyDown}>
                <thead>
                  <tr>{weekdayNames.map((name) => <th key={name} scope="col">{name}</th>)}</tr>
                </thead>
                <tbody>
                  {weeks.map((days) => (
                    <tr key={days[0]}>
                      {days.map((atDay) => {
                        const date = civil(atDay);
                        const inMonth = date.year === view.year && date.month === view.month;
                        const allowedHere = dayAllowed(atDay);
                        return (
                          <td key={atDay} id={`${id}-day-${atDay}`} role="gridcell"
                            aria-selected={atDay === selectedDay} aria-disabled={!allowedHere || undefined}
                            className={[styles.day, !inMonth && styles.outside, atDay === selectedDay && styles.chosen,
                              atDay === cursor && styles.cursor, !allowedHere && styles.off].filter(Boolean).join(" ")}
                            aria-label={dateLabel(atDay)}
                            onClick={() => {
                              if (!allowedHere) return;
                              if (dateOnly) {
                                props.onChange(moment(atDay, 0));
                                close();
                              } else commit(atDay, hour, minute);
                            }}>
                            {date.date}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {!dateOnly && <div className={styles.columns}>
            <div ref={hoursList} role="listbox" aria-label="Часы" tabIndex={0} className={styles.column}
              data-autofocus={!datetime || undefined} aria-activedescendant={`${id}-hours-${hour}`}
              onKeyDown={(event) => onColumnKeyDown(event, "hours")}>
              {options("hours", 24, hour, hourAllowed, (index) => commit(day, index, minute))}
            </div>
            <span className={styles.colon} aria-hidden="true">:</span>
            <div ref={minutesList} role="listbox" aria-label="Минуты" tabIndex={0} className={styles.column}
              aria-activedescendant={`${id}-minutes-${minute}`}
              onKeyDown={(event) => onColumnKeyDown(event, "minutes")}>
              {options("minutes", 60, minute, minuteAllowed, (index) => commit(day, hour, index))}
            </div>
          </div>}
          <div className={styles.footer}>
            {dateOnly ? <Button size="sm" disabled={selectedDay === undefined}
              onClick={() => {props.onChange(undefined); close();}}>Очистить дату</Button>
              : <Button variant="primary" size="sm" onClick={close}>Готово</Button>}
          </div>
        </div>
      )}
    </div>
  );
}
