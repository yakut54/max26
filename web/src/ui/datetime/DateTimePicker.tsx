import { Button } from "../controls/Button.tsx";
import { Icon } from "../display/Icon.tsx";
import { Select } from "../forms/Select.tsx";
import { timeLabel } from "../../lib/time.ts";
import { addMonths, civil, dateLabel, dayFrom, dayOf, daysInMonth, minuteOf, moment, monthGrid, monthNames, weekdayNames, yearRange } from "../../lib/calendar.ts";
import { layered } from "../popover.ts";
import trigger from "../forms/Select.module.css";
import styles from "./DateTimePicker.module.css";
import { useDateTimePicker } from "./useDateTimePicker.ts";
import { pickerKeys } from "./pickerKeys.ts";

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
// Custom picker of a time of day or of a moment. The panel takes the focus: Tab walks inside it,
// arrows move in the calendar or in the hour and minute columns, Enter and Escape close it. Values
// outside the allowed range stay visible but cannot be picked.
export function DateTimePicker(props: DateTimePickerProps) {
  const { label, "aria-label": ariaLabel, className, disabled = false, invalid = false, hint, min, max } = props;
  const state=useDateTimePicker(props);
  const {id,datetime,dateOnly,hasCalendar,value,root,control,panel,hoursList,minutesList,open,monthOf,view,setView,cursor,setCursor,popover,day,hour,minute,selectedDay,dayAllowed,hourAllowed,minuteAllowed,close,commit,show}=state;
  const {onTriggerKeyDown,onGridKeyDown,onColumnKeyDown,onPanelKeyDown}=pickerKeys(props,state);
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
            {props.kind === "date" ? <Button size="sm" disabled={selectedDay === undefined}
              onClick={() => {props.onChange(undefined); close();}}>Очистить дату</Button>
              : <Button variant="primary" size="sm" onClick={close}>Готово</Button>}
          </div>
        </div>
      )}
    </div>
  );
}
