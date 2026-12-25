import type { ReactNode } from "react";
import styles from "./DataTable.module.css";

export type Column<T> = {
  key:string;
  header:string;
  render:(row:T)=>ReactNode;
  nowrap?:boolean;
};
export type DataTableProps<T> = {
  columns:Column<T>[];
  rows:T[];
  // Gives a row an anchor id and page-level classes such as stripes or highlights.
  row?:(row:T,index:number)=>{id?:string;className?:string};
};

export function DataTable<T>({columns,rows,row}:DataTableProps<T>) {
  return <div className={styles.scroll}><table className={styles.table}>
    <thead><tr>{columns.map(column=><th key={column.key} scope="col">{column.header}</th>)}</tr></thead>
    <tbody>{rows.map((item,index)=>{
      const props=row?.(item,index);
      return <tr key={props?.id??index} id={props?.id} className={props?.className}>
        {columns.map(column=><td key={column.key} className={column.nowrap?styles.nowrap:undefined}>{column.render(item)}</td>)}
      </tr>;
    })}</tbody>
  </table></div>;
}
