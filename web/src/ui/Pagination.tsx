import { Button } from "./Button.tsx";
import styles from "./Pagination.module.css";

export type PaginationProps = {
  page:number;
  pageSize:number;
  total:number;
  onChange:(page:number)=>void;
  ariaLabel?:string;
  emptyLabel?:string;
};

export function Pagination({page,pageSize,total,onChange,ariaLabel="Страницы",emptyLabel="Нет записей"}:PaginationProps) {
  const pages=Math.ceil(total/pageSize);
  const start=(page-1)*pageSize;
  const range=total ? start+1+"–"+Math.min(start+pageSize,total)+" из "+total : emptyLabel;
  return <nav className={styles.nav} aria-label={ariaLabel}>
    <span className={styles.range} role="status">{range}</span>
    <Button onClick={()=>onChange(page-1)} disabled={page<=1}>← Назад</Button>
    <span className={styles.page}>{pages?page+" / "+pages:"—"}</span>
    <Button onClick={()=>onChange(page+1)} disabled={page>=pages}>Вперёд →</Button>
  </nav>;
}
