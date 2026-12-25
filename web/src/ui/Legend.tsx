import { Badge } from "./Badge.tsx";
import { Icon } from "./Icon.tsx";
import type { BadgeVariant, IconName } from "./types.ts";
import styles from "./Legend.module.css";

export type LegendItem = {variant:BadgeVariant; icon?:IconName; label:string};
export type LegendProps = {items:LegendItem[]};

// Explains the badges used in a section.
export function Legend({items}:LegendProps) {
  return <div className={styles.legend}>
    {items.map(item=><Badge key={item.label} variant={item.variant} size="sm"
      icon={item.icon&&<Icon name={item.icon} size={12}/>}>{item.label}</Badge>)}
  </div>;
}
