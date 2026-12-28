import type { ReactNode } from "react";
import type { StatusTone } from "../types.ts";
import styles from "./StatusPill.module.css";

export type { StatusTone } from "../types.ts";
export type StatusPillProps = {tone:StatusTone; children:ReactNode};

// Colored dot with a label. Announced by screen readers whenever the text changes.
export function StatusPill({tone,children}:StatusPillProps) {
  return <span className={[styles.pill,styles[tone]].join(" ")}>
    <span className={styles.dot} aria-hidden="true"/>
    <span role="status">{children}</span>
  </span>;
}
