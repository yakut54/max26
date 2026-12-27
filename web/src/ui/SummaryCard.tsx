import type { ReactNode } from "react";
import { CardHeader, type CardHeaderProps } from "./CardHeader.tsx";
import { Card } from "./Card.tsx";
import { StatCard, type StatCardProps } from "./StatCard.tsx";
import styles from "./SummaryCard.module.css";

export type SummaryCardProps = CardHeaderProps & {
  metrics?: Pick<StatCardProps, "label" | "value">[];
  children?: ReactNode;
  detail?: Pick<StatCardProps, "label" | "value" | "note">;
  actions?: ReactNode;
  className?: string;
};

export function SummaryCard({
  title,
  subtitle,
  image,
  initial,
  status,
  metrics,
  children,
  detail,
  actions,
  className,
}: SummaryCardProps) {
  return (
    <Card as="article" density="spacious" className={className}>
      <CardHeader
        title={title}
        subtitle={subtitle}
        image={image}
        initial={initial}
        status={status}
      />
      {!!metrics?.length && (
        <div className={styles.metrics}>
          {metrics.map((metric, index) => (
            <StatCard key={index} {...metric} tone="metric" />
          ))}
        </div>
      )}
      {children}
      {detail && (
        <StatCard {...detail} tone="detail" className={styles.detail} />
      )}
      {actions}
    </Card>
  );
}
