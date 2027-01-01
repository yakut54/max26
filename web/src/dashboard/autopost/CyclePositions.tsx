import { useMemo, useState } from "react";
import { Button, Countdown, Grid, Icon, Select, type SelectOption } from "../../ui/index.ts";
import { autoProgress, autoTiming, completedPositions, type Kind } from "../../../../scripts/autopost/autopost-model.ts";
import { scheduleState } from "../../../../scripts/admin/admin-model.ts";
import { momentLabel, stamp } from "../../lib/format.ts";
import { replacement } from "./PublicationResult.tsx";
import { PostPreview, type PreviewCache } from "./PostPreview.tsx";
import { cycleTimeFor } from "./cycle-times.ts";
import type { Props } from "./AutopostCard.tsx";
import styles from "./Autopost.module.css";

type CycleProps = Props & {
  cycle: Kind[];
  periodHours: number;
  options: SelectOption[];
  onChange: (cycle: Kind[]) => void;
};

export function CyclePositions({ report, now, online, cycle, periodHours, options, onChange }: CycleProps) {
  const [expanded, setExpanded] = useState(false);
  const auto = report.auto!;
  const item = report.config!.autopost!;
  const { slot, pending } = auto.progress;
  const current = cycle.length === item.cycle.length ? slot : autoProgress(auto.entries, cycle.length).slot;
  const completed = completedPositions(auto.entries, current);
  const cycleId = completed.get(0)?.id;
  const previews = useMemo<PreviewCache>(() => new Map(), [cycleId]);
  const timing = autoTiming(item, auto.progress, now, report.nextAt);
  const preparing = online && auto.busy && ["listing","image","link"].includes(timing.kind);
  const enabled = item.status === "active" && online && !!report.workerOnline &&
    report.run?.status === "running" && !report.pauseAll && report.dual?.pausedAt == null;
  const scheduleOpen = scheduleState(item, now).open;
  const label = preparing && current === slot ? "Готовим" : pending?.slot === current ? "Сверяем" :
    auto.progress.waitingForListing && current===slot && timing.kind==="listing" ? "Ждём объявление" : "Следующий";
  const start = expanded ? 0 : Math.max(0, Math.min(current - 1, cycle.length - 4));
  const visible = cycle.slice(start, expanded ? cycle.length : start + 4);

  return <>
    <Grid columns="pair" className={styles.cycle}>
      {visible.map((kind, offset) => {
        const index = start + offset;
        const done = index < current;
        const next = index === current;
        const entry = completed.get(index);
        const badge = entry && replacement(entry);
        const title = "Пост " + (index + 1);
        const uncertain=entry?.state==="unconfirmed";
        const state = uncertain ? "unconfirmed" : done ? "done" : next ? "current" : "upcoming";
        const status = uncertain ? "Без подтверждения" : done ? "Выполнено" : next ? label : "В очереди";
        const time = entry || done ? undefined : cycleTimeFor({
          timing, progress: auto.progress, now, periodHours, length: cycle.length, enabled, scheduleOpen,
        }, index, current);
        const exact = entry?.at;
        const estimated = time?.kind === "estimate" ? time.at : undefined;
        const search = time?.kind === "search" ? time.at : undefined;
        const at = exact ?? estimated ?? search;
        const timeText = exact !== undefined
          ? momentLabel(exact, now)
          : estimated !== undefined
            ? "≈ " + momentLabel(estimated, now)
            : search !== undefined
              ? "Поиск с " + momentLabel(search, now)
              : done ? "Время неизвестно" : "Время уточняется";
        const timeTitle = exact !== undefined
          ? (uncertain ? "Время попытки. Публикация не подтверждена. " : "Время публикации. ") +
            stamp(exact) + " · Новосибирск"
          : estimated !== undefined
            ? "Оценка по интервалу цикла. " + stamp(estimated) + " · Новосибирск"
            : search !== undefined
              ? "Следующий поиск объявления. " + stamp(search) + " · Новосибирск"
              : done
                ? "Нет записи о публикации."
                : "Цикл вне расписания или время ещё не рассчитано.";
        return <div key={index} className={styles.position} data-state={state}
          aria-current={next ? "step" : undefined}>
          <div className={styles.positionLabel}>
            <span>{title}</span>
            {entry && !uncertain && <span className={styles.positionPreview}>
              <PostPreview key={entry.id} entry={entry} label={title} cache={previews}/>
            </span>}
            <div className={styles.positionMeta}>
              <span className={styles.positionTime}>
                {at !== undefined
                  ? <time dateTime={new Date(at).toISOString()} title={timeTitle}>{timeText}</time>
                  : <span title={timeTitle}>{timeText}</span>}
              </span>
              {next && estimated !== undefined && <span className={styles.positionCountdown}
                role="timer" aria-label="До следующего поста">
                {estimated > now ? "через " : ""}<Countdown deadline={estimated} now={now} zero="Сейчас"/>
              </span>}
              <span className={styles.positionStatus}>
                {done && !uncertain && <Icon name="check" size={14}/>}
                {status}
              </span>
            </div>
          </div>
          <Select aria-label={[title, timeText, status, badge?.description].filter(Boolean).join(" · ")}
            suffix={badge?.badge} options={options} value={kind}
            onChange={value => onChange(cycle.map((entry, i) => i === index ? value as Kind : entry))}/>
        </div>;
      })}
    </Grid>
    {cycle.length > 4 && <Button aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
      {expanded ? "Свернуть" : "Показать все · " + cycle.length}
    </Button>}
  </>;
}
