import type { ReactNode } from "react";
import styles from "./Card.module.css";

export type CardProps = {id?:string; title?:ReactNode; actions?:ReactNode; className?:string; children?:ReactNode};

export function Card({id,title,actions,className,children}:CardProps) {
  return <section id={id} className={[styles.card,className].filter(Boolean).join(" ")}>
    {(title||actions)&&<div className={styles.bar}>
      {title&&<h2 className={styles.title}>{title}</h2>}
      {actions}
    </div>}
    {children}
  </section>;
}
