import type { ElementType, ReactNode } from "react";
import styles from "./Text.module.css";

export type TextProps = {
  as?:"p"|"span"|"div"|"small";
  size?:"sm"|"md";
  tone?:"default"|"muted"|"danger"|"warning"|"success";
  weight?:"regular"|"medium"|"semibold";
  role?:string;
  className?:string;
  children?:ReactNode;
};

export function Text({as="p",size="md",tone="default",weight="regular",role,className,children}:TextProps) {
  const Tag=as as ElementType;
  return <Tag role={role} className={[styles.text,size==="sm"&&styles.sm,tone!=="default"&&styles[tone],weight!=="regular"&&styles[weight],className].filter(Boolean).join(" ")}>
    {children}
  </Tag>;
}
