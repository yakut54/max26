import type { ReactNode } from "react";
import { Heading } from "../display/Heading.tsx";
import styles from "./Card.module.css";

export type CardProps = {
  id?: string;
  as?: "section" | "article" | "div";
  density?: "regular" | "spacious";
  title?: ReactNode;
  actions?: ReactNode;
  className?: string;
  children?: ReactNode;
};

export function Card({
  id,
  as: Tag = "section",
  density = "regular",
  title,
  actions,
  className,
  children,
}: CardProps) {
  return (
    <Tag
      id={id}
      className={[styles.card, styles[density], className]
        .filter(Boolean)
        .join(" ")}
    >
      {(title || actions) && (
        <div className={styles.bar}>
          {title && <Heading level={2}>{title}</Heading>}
          {actions}
        </div>
      )}
      {children}
    </Tag>
  );
}
