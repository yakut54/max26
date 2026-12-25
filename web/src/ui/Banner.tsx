import type { ReactNode } from "react";
import styles from "./Banner.module.css";

export type BannerProps = {
  tone?:"success"|"info"|"warning"|"danger";
  icon?:ReactNode;
  label?:ReactNode;
  title?:ReactNode;
  trailing?:ReactNode;
  className?:string;
  children?:ReactNode;
};

// One-line highlighted message: leading label with an icon, emphasized title, optional right-aligned meta.
export function Banner({tone="info",icon,label,title,trailing,className,children}:BannerProps) {
  return <div className={[styles.banner,styles[tone],className].filter(Boolean).join(" ")} role="status">
    {(icon||label)&&<span>{icon&&<span aria-hidden="true">{icon} </span>}{label}</span>}
    {title&&<b className={styles.title}>{title}</b>}
    {children}
    {trailing&&<span className={styles.trailing}>{trailing}</span>}
  </div>;
}
