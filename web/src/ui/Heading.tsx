import type { ElementType, ReactNode } from "react";
import styles from "./Heading.module.css";

export type HeadingProps = {level?:1|2|3|4; id?:string; className?:string; children?:ReactNode};

export function Heading({level=2,id,className,children}:HeadingProps) {
  const Tag=("h"+level) as ElementType;
  return <Tag id={id} className={[styles.heading,styles["h"+level],className].filter(Boolean).join(" ")}>{children}</Tag>;
}
