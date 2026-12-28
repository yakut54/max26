import { useRef, useState, type ReactNode } from "react";
import { slicePage } from "../../lib/pagination.ts";
import { Pagination } from "../../ui/index.ts";
import styles from "../Dashboard.module.css";

type Props<T> = {
  items: T[];
  pageSize: number;
  children: (rows: T[]) => ReactNode;
};

export function ChatPages<T>({ items, pageSize, children }: Props<T>) {
  const [page, setPage] = useState(1);
  const top = useRef<HTMLDivElement>(null);
  const visible = slicePage(items, page, pageSize);
  if (page !== visible.page) setPage(visible.page);

  function changePage(next: number) {
    setPage(next);
    const element = top.current;
    if (element && element.getBoundingClientRect().top < 0) {
      element.scrollIntoView({ block: "start" });
    }
  }

  const controls = (label: string) => <Pagination compact ariaLabel={label}
    page={visible.page} pageSize={pageSize} total={items.length} onChange={changePage} />;

  return <div className={styles.chatPages} ref={top}>
    {visible.pages > 1 && controls("Страницы чатов сверху")}
    {children(visible.rows)}
    {visible.pages > 1 && controls("Страницы чатов снизу")}
  </div>;
}
