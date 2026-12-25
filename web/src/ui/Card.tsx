import type { ReactNode } from "react";
import { Heading } from "./Heading.tsx";
import styles from "./Card.module.css";

export type CardProps = {id?:string; title?:ReactNode; actions?:ReactNode; className?:string; children?:ReactNode};

export function Card({id,title,actions,className,children}:CardProps) {
  return <section id={id} className={[styles.card,className].filter(Boolean).join(" ")}>
    {(title||actions)&&<div className={styles.bar}>
      {title&&<Heading level={2}>{title}</Heading>}
      {actions}
    </div>}
    {children}
  </section>;
}
