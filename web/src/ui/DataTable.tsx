import type { CSSProperties, ReactNode } from "react";
import styles from "./DataTable.module.css";

export type Column<T> = {
  key:string;
  header:string;
  render:(row:T)=>ReactNode;
  nowrap?:boolean;
  // Column width. With the "fixed" layout every column needs one and gets exactly that share.
  width?:string;
};
export type DataTableProps<T> = {
  columns:Column<T>[];
  rows:T[];
  // "fixed" follows the given widths exactly; "auto" lets the browser size the columns by their content.
  layout?:"auto"|"fixed";
  minWidth?:string;
  // Gives a row an anchor id and a look: stripes for readability, highlight for the row in focus.
  row?:(row:T,index:number)=>{id?:string; stripe?:boolean; highlight?:boolean};
};

export function DataTable<T>({columns,rows,row,layout="auto",minWidth}:DataTableProps<T>) {
  const style=minWidth?{"--min-width":minWidth} as CSSProperties:undefined;
  return <div className={styles.scroll}><table className={[styles.table,layout==="fixed"&&styles.fixed].filter(Boolean).join(" ")} style={style}>
    <thead><tr>{columns.map(column=><th key={column.key} scope="col" style={column.width?{width:column.width}:undefined}>{column.header}</th>)}</tr></thead>
    <tbody>{rows.map((item,index)=>{
      const props=row?.(item,index);
      return <tr key={props?.id??index} id={props?.id}
        className={[props?.stripe&&styles.stripe,props?.highlight&&styles.highlight].filter(Boolean).join(" ")||undefined}>
        {columns.map(column=><td key={column.key} className={column.nowrap?styles.nowrap:undefined}>{column.render(item)}</td>)}
      </tr>;
    })}</tbody>
  </table></div>;
}
