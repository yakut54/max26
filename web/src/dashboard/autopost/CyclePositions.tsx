import { useState } from "react";
import { Button, Grid, Icon, Select, type SelectOption } from "../../ui/index.ts";
import { autoProgress, autoTiming, type Kind } from "../../../../scripts/autopost/autopost-model.ts";
import type { Props } from "./AutopostCard.tsx";
import styles from "./Autopost.module.css";

type CycleProps = Props & {
  cycle: Kind[];
  options: SelectOption[];
  onChange: (cycle: Kind[]) => void;
};

export function CyclePositions({ report, now, online, cycle, options, onChange }: CycleProps) {
  const [expanded, setExpanded] = useState(false);
  const auto = report.auto!;
  const item = report.config!.autopost!;
  const { slot, pending } = auto.progress;
  const current = cycle.length === item.cycle.length ? slot : autoProgress(auto.entries, cycle.length).slot;
  const timing = autoTiming(item, auto.progress, now, report.nextAt);
  const preparing = online && auto.busy && timing.kind !== "greeting" && timing.kind !== "banner";
  const label = pending?.slot === current ? "Нужна сверка" : preparing && current === slot ? "Готовим" : "Следующий";
  const start = expanded ? 0 : Math.max(0, Math.min(current - 1, cycle.length - 4));
  const visible = cycle.slice(start, expanded ? cycle.length : start + 4);

  return <>
    <Grid columns="pair" className={styles.cycle}>
      {visible.map((kind, offset) => {
        const index = start + offset;
        const done = index < current;
        const next = index === current;
        const state = done ? "done" : next ? "current" : "upcoming";
        return <div key={index} className={styles.position} data-state={state}
          aria-current={next ? "step" : undefined}>
          <Select label={<span className={styles.positionLabel}>
            <span>Пост {index + 1}</span>
            <span className={styles.positionStatus}>
              {done && <Icon name="check" size={14}/>}
              {done ? "Выполнено" : next ? label : "В очереди"}
            </span>
          </span>} options={options} value={kind}
            onChange={value => onChange(cycle.map((entry, i) => i === index ? value as Kind : entry))}/>
        </div>;
      })}
    </Grid>
    {cycle.length > 4 && <Button aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
      {expanded ? "Свернуть" : "Показать все · " + cycle.length}
    </Button>}
  </>;
}
