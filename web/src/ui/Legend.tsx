import { Badge, type BadgeVariant } from "./Badge.tsx";
import styles from "./Legend.module.css";

export type LegendItem = {variant:BadgeVariant; label:string};
export type LegendProps = {items:LegendItem[]};

export function Legend({items}:LegendProps) {
  return <div className={styles.legend}>
    {items.map(item=><Badge key={item.label} variant={item.variant} size="sm">{item.label}</Badge>)}
  </div>;
}
