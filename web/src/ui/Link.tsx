import type { AnchorHTMLAttributes } from "react";
import styles from "./Link.module.css";

export type LinkProps = AnchorHTMLAttributes<HTMLAnchorElement> & {variant?:"brand"|"inherit"|"muted"};

export function Link({variant="brand",className,...rest}:LinkProps) {
  return <a {...rest} className={[styles.link,styles[variant],className].filter(Boolean).join(" ")}/>;
}
