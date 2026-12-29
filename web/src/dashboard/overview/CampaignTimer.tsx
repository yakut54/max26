import { Countdown } from "../../ui/index.ts";
import { clock, dayStamp, stamp } from "../../lib/format.ts";
import { crossesMidnight, scheduleState, windowLabel } from "../../../../scripts/admin/admin-model.ts";
import type { Mailing } from "../../../../scripts/admin/admin-model.ts";
import { frozenInterval } from "../shared/summary.ts";

export function campaignTimer({item, id, now, nextAt, frozenAt, end, schedule, locked, paused, current}:{
  item?:Mailing;
  id:number;
  now:number;
  nextAt:number;
  frozenAt?:number;
  end:number;
  schedule:ReturnType<typeof scheduleState>;
  locked:boolean;
  paused:boolean;
  current:boolean;
}) {
  const open = schedule.open;
  // When the closed sending time opens again: today, tomorrow or a dated moment.
  const opensAt =
    schedule.next === undefined
      ? ""
      : dayStamp(schedule.next) === dayStamp(now)
        ? "Сегодня в " + clock(schedule.next)
        : dayStamp(schedule.next) === dayStamp(now + 86400000)
          ? "Завтра в " + clock(schedule.next)
          : stamp(schedule.next);
  const waiting = nextAt > (frozenAt ?? now);
  const timerLabel = paused
    ? "Отправка приостановлена"
    : locked
      ? frozenAt !== undefined && waiting && open && nextAt < end
        ? "Ожидание после возобновления"
        : "Общая пауза"
      : schedule.reason === "not_started"
        ? "Старт"
        : schedule.reason === "outside_window"
          ? "Начало проверок"
          : waiting
            ? "До возможной отправки"
            : "Следующая проверка";
  const timerValue = paused ? (
    "После возобновления"
  ) : locked && !frozenAt ? (
    "Останавливается…"
  ) : schedule.next !== undefined &&
    (schedule.reason === "not_started" ||
      schedule.reason === "outside_window") ? (
    schedule.reason === "not_started" ? (
      stamp(schedule.next)
    ) : (
      opensAt
    )
  ) : nextAt >= end ? (
    "В следующий рабочий день"
  ) : waiting ? (
    <Countdown
      deadline={nextAt}
      now={now}
      zero="Сейчас"
      frozen={frozenInterval(nextAt, frozenAt)}
    />
  ) : locked ? (
    "После возобновления"
  ) : current ? (
    "Проверяем чат"
  ) : (
    "В очереди"
  );
  return {
  label: timerLabel,
  value: (
    <span
      role="timer"
      aria-label={"Рассылка " + id + " · " + timerLabel}
    >
      {timerValue}
    </span>
  ),
  note:
    waiting && !locked && nextAt < end
      ? (paused ? "При возобновлении — не раньше " : "Не раньше ") +
        clock(nextAt)
      : !open && !paused && !locked && schedule.next !== undefined
        ? "По очереди · " +
          windowLabel(item!) +
          (crossesMidnight(item!) ? " следующего дня" : "") +
          " по Новосибирску"
        : undefined,
  };
}
