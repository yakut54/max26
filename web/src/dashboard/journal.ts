import type { Entry, Report } from "./report.ts";
import { stamp } from "../lib/format.ts";

export type JournalRecord = Entry & {id:string; name:string;auto?:import("../../../scripts/autopost-model.ts").AutoEntry};
export const journalPageSize = 10;

export const normalize = (value:string) => value.toLocaleLowerCase("ru-RU").replaceAll("ё","е").replace(/\s+/gu," ").trim();

export function buildRecords(report:Report):JournalRecord[] {
  const records:JournalRecord[]=report.chats.flatMap(chat=>chat.entries.map(entry=>({...entry,id:chat.id,name:chat.name})));
  const target=report.config?.autopost?.target;
  if(target && report.auto) for(const auto of report.auto.entries){
    records.push({id:target.id,name:target.name,auto,at:auto.at,source:"confirmed",threshold:0});
  }
  return records.sort((a,b)=>(b.at??0)-(a.at??0));
}

export const sourceLabel = (source:Entry["source"]) => source==="snapshot"?"Из состояния":"Подтверждено";

// Every search term must appear in the chat name, date or source text of the record.
export function searchJournal(records:JournalRecord[], chatId:string, query:string):JournalRecord[] {
  const terms=normalize(query).split(" ").filter(Boolean);
  return records.filter(record=>{
    if(chatId&&chatId!==record.id) return false;
    const text=normalize([record.name,stamp(record.at),sourceLabel(record.source)].join(" "));
    return terms.every(term=>text.includes(term));
  });
}

export function slicePage<T>(items:T[], page:number, size=journalPageSize) {
  const pages=Math.ceil(items.length/size);
  const current=Math.max(1,Math.min(page,pages));
  const start=(current-1)*size;
  return {page:current,pages,start,rows:items.slice(start,start+size)};
}
