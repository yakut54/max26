import styles from "./Spinner.module.css";

export type SpinnerProps = {size?:number; className?:string; label?:string};

export function Spinner({size=15,className,label="Загрузка"}:SpinnerProps) {
  return <span className={[styles.spin,className].filter(Boolean).join(" ")} style={{width:size,height:size}} role="img" aria-label={label}/>;
}
