import type { ReactNode } from "react";
import styles from "./Progress.module.css";

export type ProgressProps = {
  label: ReactNode;
  value: number;
  max: number;
  "aria-label"?: string;
  className?: string;
};

export function Progress({ label, value, max, "aria-label": ariaLabel, className }: ProgressProps) {
  return (
    <div className={[styles.progress, className].filter(Boolean).join(" ")}>
      <span>{label}</span>
      <b>{value} из {max}</b>
      <progress
        value={value}
        max={max}
        aria-label={ariaLabel ?? (typeof label === "string" ? label : undefined)}
      />
    </div>
  );
}
