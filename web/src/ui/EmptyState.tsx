import type { ReactNode } from "react";
import styles from "./EmptyState.module.css";

export type EmptyStateProps = {children:ReactNode};

export function EmptyState({children}:EmptyStateProps) {
  return <p className={styles.empty}>{children}</p>;
}
