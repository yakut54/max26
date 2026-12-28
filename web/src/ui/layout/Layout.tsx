import type { ReactNode } from "react";
import { Button } from "../controls/Button.tsx";
import styles from "./Layout.module.css";

type LayoutProps = {children:ReactNode; className?:string};

export function Stack({children,className}:LayoutProps) {
  return <div className={[styles.stack,className].filter(Boolean).join(" ")}>{children}</div>;
}

export function Grid({children,className,columns="responsive"}:LayoutProps & {
  columns?:"responsive"|"pair"|"editor";
}) {
  return <div className={[styles.grid,styles[columns],className].filter(Boolean).join(" ")}>{children}</div>;
}

export function Row({children,className,spread=false}:LayoutProps & {spread?:boolean}) {
  return <div className={[styles.row,spread&&styles.spread,className].filter(Boolean).join(" ")}>{children}</div>;
}

export function SaveBar({children,onDiscard}:LayoutProps & {onDiscard:()=>void}) {
  return <Row className={styles.saveBar}>
    {children}
    <Button onClick={onDiscard}>Отменить изменения</Button>
  </Row>;
}
