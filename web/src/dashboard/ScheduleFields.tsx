import { Checkbox, DateTimePicker, Heading } from "../ui/index.ts";
import { crossesMidnight, defaultWindow, type Schedule } from "../../../scripts/admin-model.ts";
import styles from "./Admin.module.css";

const nextQuarter = () => Math.floor(Date.now() / 900000) * 900000 + 900000;
const month = 30 * 86400000;

export function TimeWindowFields({start,end,update}: {
  start:number;
  end:number;
  update:(patch:Schedule)=>void;
}) {
  return (
    <div className={styles.window}>
      <DateTimePicker kind="time" label="С" value={start} exclude={end}
        onChange={start => update({ start })} />
      <DateTimePicker kind="time" label="До" value={end} exclude={start}
        hint={crossesMidnight({ start, end }) ? "На следующий день" : undefined}
        onChange={end => update({ end })} />
    </div>
  );
}

export function ScheduleFields({item, update}: {item: Schedule; update: (patch: Schedule) => void}) {
  const start = item.start ?? defaultWindow.start;
  const end = item.end ?? defaultWindow.end;
  const limited = start !== end;
  return (
    <>
      <Heading level={3}>Расписание</Heading>
      <Checkbox checked={item.startsAt !== undefined}
        onChange={on => update({ startsAt: on ? nextQuarter() : undefined })}>
        Начать в указанное время
      </Checkbox>
      {item.startsAt !== undefined && (
        <DateTimePicker kind="datetime" label="Начало действия" value={item.startsAt}
          max={item.endsAt === undefined ? undefined : item.endsAt - 60000}
          onChange={startsAt => update({ startsAt })} />
      )}
      <Checkbox checked={item.endsAt !== undefined}
        onChange={on => update({ endsAt: on
          ? (item.startsAt ?? nextQuarter()) + month
          : undefined })}>
        Остановить в указанное время
      </Checkbox>
      {item.endsAt !== undefined && (
        <DateTimePicker kind="datetime" label="Окончание действия" value={item.endsAt}
          min={item.startsAt === undefined ? undefined : item.startsAt + 60000}
          onChange={endsAt => update({ endsAt })} />
      )}
      <Checkbox checked={limited}
        onChange={on => update(on
          ? { start: defaultWindow.start, end: defaultWindow.end }
          : { start: 0, end: 0 })}>
        Отправлять только в указанное время
      </Checkbox>
      {limited && <TimeWindowFields start={start} end={end} update={update} />}
      <small>Новосибирск · UTC+7</small>
    </>
  );
}
