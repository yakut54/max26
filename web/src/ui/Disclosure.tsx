import type { ReactNode } from "react";
import styles from "./Disclosure.module.css";

export type DisclosureProps = {
  title: ReactNode;
  children: ReactNode;
  className?: string;
  summaryClassName?: string;
};

export function Disclosure({ title, children, className, summaryClassName }: DisclosureProps) {
  return <details className={className}>
    <summary className={[styles.summary, summaryClassName].filter(Boolean).join(" ")}>{title}</summary>
    {children}
  </details>;
}
