import type { ReactNode } from "react";
import styles from "./StatusPill.module.css";

export type StatusTone = "idle" | "run" | "paused" | "wait" | "review";
export type StatusPillProps = {tone:StatusTone; children:ReactNode};

export function StatusPill({tone,children}:StatusPillProps) {
  return <span className={styles.state}>
    <span className={styles.dot+" "+styles[tone]} aria-hidden="true"/>
    <span className={styles.text} role="status">{children}</span>
  </span>;
}
