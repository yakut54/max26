import { Button } from "../controls/Button.tsx";
import { Icon } from "../display/Icon.tsx";
import { pageItems } from "../../lib/pagination.ts";
import styles from "./Pagination.module.css";

export type PaginationProps = {
  page:number;
  pageSize:number;
  total:number;
  onChange:(page:number)=>void;
  ariaLabel?:string;
  prevLabel?:string;
  nextLabel?:string;
  emptyLabel?:string;
  compact?:boolean;
};

export function Pagination({page,pageSize,total,onChange,ariaLabel="Страницы",prevLabel="Назад",nextLabel="Вперёд",emptyLabel="Нет записей",compact=false}:PaginationProps) {
  const pages=Math.ceil(total/pageSize);
  const start=(page-1)*pageSize;
  const range=total?`${start+1}–${Math.min(start+pageSize,total)} из ${total}`:emptyLabel;
  return <nav className={compact?styles.compact:styles.pagination} aria-label={ariaLabel}>
    <span className={styles.range} role="status">{range}</span>
    <div className={styles.pages}>
      <Button variant="ghost" size="sm" icon={<Icon name="arrow-left" size={15}/>} aria-label={prevLabel}
        onClick={()=>onChange(page-1)} disabled={page<=1}/>
      {(compact && pages>5 ? [...new Set([1,page,pages])] : pageItems(page,pages)).map((item,index)=>item==="…"
        ?<span key={"gap"+index} className={styles.gap} aria-hidden="true">…</span>
        :<button key={item} type="button" className={[styles.page,item===page&&styles.current].filter(Boolean).join(" ")}
          aria-current={item===page?"page":undefined} onClick={()=>onChange(item)}>{item}</button>)}
      <Button variant="ghost" size="sm" icon={<Icon name="arrow-right" size={15}/>} aria-label={nextLabel}
        onClick={()=>onChange(page+1)} disabled={page>=pages}/>
    </div>
  </nav>;
}
