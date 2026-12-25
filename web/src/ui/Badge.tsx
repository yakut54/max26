import type { ReactNode } from "react";
import type { BadgeVariant } from "./types.ts";
import styles from "./Badge.module.css";

export type { BadgeVariant } from "./types.ts";
export type BadgeProps = {variant:BadgeVariant; size?:"sm"|"md"; className?:string; children?:ReactNode};

export function Badge({variant,size="md",className,children}:BadgeProps) {
  return <span className={[styles.badge,styles[variant],size==="sm"&&styles.sm,className].filter(Boolean).join(" ")}>{children}</span>;
}
