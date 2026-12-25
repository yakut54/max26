import type { ReactNode } from "react";
import { Icon } from "./Icon.tsx";
import type { IconName } from "./types.ts";
import styles from "./EmptyState.module.css";

export type EmptyStateProps = {icon?:IconName; title:ReactNode; description?:ReactNode; action?:ReactNode};

// Explains why a section shows nothing and offers the way out, such as resetting the filters.
export function EmptyState({icon="search",title,description,action}:EmptyStateProps) {
  return <div className={styles.empty}>
    <span className={styles.icon}><Icon name={icon} size={20}/></span>
    <span className={styles.title}>{title}</span>
    {description&&<span className={styles.description}>{description}</span>}
    {action&&<span className={styles.action}>{action}</span>}
  </div>;
}
