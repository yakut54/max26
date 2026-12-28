// Page numbers shown by the pagination component. Pure, so the rules are tested without a DOM.
export type PageItem = number | "…";

export function slicePage<T>(items:T[], page:number, size:number) {
  const pages=Math.ceil(items.length/size);
  const current=Math.max(1,Math.min(page,pages));
  const start=(current-1)*size;
  return {page:current,pages,start,rows:items.slice(start,start+size)};
}

export function pageItems(page:number, pages:number):PageItem[] {
  if(pages<=0) return [];
  if(pages<=7) return Array.from({length:pages},(_,index)=>index+1);
  // The first and the last page are always visible; the current page keeps one neighbour on each side.
  const around=[page-1,page,page+1].filter(number=>number>=2&&number<=pages-1);
  const items:PageItem[]=[1];
  if((around[0]??1)>2) items.push("…");
  items.push(...around);
  if((around.at(-1)??pages)<pages-1) items.push("…");
  items.push(pages);
  return items;
}
