import { useRef } from "react";
import { Checkbox, DateTimePicker, Heading, RadioGroup } from "../../ui/index.ts";
import { crossesMidnight, defaultWindow, type Schedule } from "../../../../scripts/admin/admin-model.ts";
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
  const previousWindow = useRef(limited ? {start,end} : defaultWindow);
  const changeMode = (mode:string) => {
    if(mode==="all"){
      previousWindow.current={start,end};
      update({start:0,end:0});
    }else update(previousWindow.current);
  };
  return (
    <>
      <Heading level={3} className={styles.scheduleHeading}>Срок действия</Heading>
      <Checkbox checked={item.startsAt !== undefined}
        onChange={on => update({ startsAt: on ? Math.min(nextQuarter(),(item.endsAt??Infinity)-60000) : undefined })}>
        Указать дату и время запуска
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
        Указать дату и время остановки
      </Checkbox>
      {item.endsAt !== undefined && (
        <DateTimePicker kind="datetime" label="Окончание действия" value={item.endsAt}
          min={item.startsAt === undefined ? undefined : item.startsAt + 60000}
          onChange={endsAt => update({ endsAt })} />
      )}
      <Heading level={3} className={styles.scheduleHeading}>Часы отправки каждый день</Heading>
      <RadioGroup label="Часы отправки каждый день" value={limited?"window":"all"} onChange={changeMode}
        options={[{value:"all",label:"Круглосуточно"},{value:"window",label:"По часам"}]} />
      {limited && <TimeWindowFields start={start} end={end} update={update} />}
      <small>Новосибирск · UTC+7</small>
    </>
  );
}
