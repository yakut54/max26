import type { ReactNode } from "react";
import styles from "./StatCard.module.css";

export type StatCardProps = {
  label:ReactNode;
  value:ReactNode;
  note?:ReactNode;
  // inverse: inside a colored bar; brand: filled accent tile; soft: tinted tile; plain: white tile.
  tone?:"plain"|"inverse"|"brand"|"soft"|"metric"|"detail";
  className?:string;
};

export function StatCard({label,value,note,tone="plain",className}:StatCardProps) {
  return <div className={[styles.card,styles[tone],className].filter(Boolean).join(" ")}>
    <span className={styles.label}>{label}</span>
    <b className={styles.value}>{value}</b>
    {note&&<small className={styles.note}>{note}</small>}
  </div>;
}
