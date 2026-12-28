import type { ReactNode } from "react";
import { Icon } from "../display/Icon.tsx";
import type { IconName, Tone } from "../types.ts";
import styles from "./Banner.module.css";

const icons: Record<Tone, IconName> = {
  success: "check",
  info: "info",
  warning: "alert",
  danger: "alert",
};

export type BannerProps = {
  tone?: Tone;
  title?: ReactNode;
  trailing?: ReactNode;
  action?: ReactNode;
  // "alert" makes assistive technology read the message at once, which suits errors.
  role?: "status" | "alert";
  className?: string;
  children?: ReactNode;
};

// One-line highlighted message: tone icon, emphasized title, free text and optional right-aligned meta.
export function Banner({
  tone = "info",
  title,
  trailing,
  action,
  role = "status",
  className,
  children,
}: BannerProps) {
  return (
    <div
      className={[styles.banner, styles[tone], className]
        .filter(Boolean)
        .join(" ")}
      role={role}
    >
      <span className={styles.chip} aria-hidden="true">
        <Icon name={icons[tone]} size={14} />
      </span>
      <span className={styles.body}>
        {title && <span className={styles.title}>{title}</span>}
        {children}
      </span>
      {action}
      {trailing && <span className={styles.trailing}>{trailing}</span>}
    </div>
  );
}
