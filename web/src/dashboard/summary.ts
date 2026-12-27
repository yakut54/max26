import type { BadgeVariant } from "../ui/types.ts";
import type { Report } from "./report.ts";
import { clock, dayStamp, stamp } from "../lib/format.ts";
import { isActive, isPaused, schedulerLabel } from "./control.ts";
import { buildRecords } from "./journal.ts";

const reasons:Record<string,string> = {ready:"Готов",skipped:"Пропущен",draft:"Есть черновик",restricted:"Ограничение",incomplete:"История неполная",previous:"Уже опубликовано",confirmed:"Отправлено",threshold:"Ожидание",pinned_links:"Ограничение ссылок в закрепе",editor:"Редактор недоступен",newer_publication:"Найдена другая публикация Y"};
const gaps:Record<string,string> = {missing:"Точка отсчёта вне истории",overlap:"Нет совпадения между фрагментами",limit:"Достигнут предел прокрутки",unavailable:"MAX показал неполный список"};

export type SummaryRow = {
  id:string;
  // Row id that in-page links scroll to.
  anchor:string;
  name:string;
  // Publications since the Novosibirsk midnight.
  sent:number;
  lastAt:number|null;
  total:number;
  status:string;
  variant:BadgeVariant;
  detail:string|null;
  // Label of the chat that is next in the queue, null for the other rows.
  next:string|null;
  checkedAt:number|undefined;
};

export type Schedule = {
  deadline:number|null;
  // Remaining ms while paused; the countdown shows it instead of ticking.
  frozen:number|null;
  nextCheck:string;
  nextChat:string|null;
  nextPass:string;
  passNote:string;
  progress:string;
  stop:string;
};

export function summaryRows(data:Report, now:number):SummaryRow[] {
  const {chats,run,pending}=data;
  const paused=isPaused(data);
  const scheduled=isActive(data,now)&&!pending&&data.nextAt<(run?.end??0);
  const nextId=scheduled?chats[data.cursor]?.id??null:null;
  const today=dayStamp(now);
  const sentToday=new Map<string,number>();
  for(const record of buildRecords(data))
    if(record.at&&dayStamp(record.at)===today) sentToday.set(record.id,(sentToday.get(record.id)??0)+1);
  const rows = [...chats].sort((a,b)=>(b.entries.at(-1)?.at??0)-(a.entries.at(-1)?.at??0)).map(chat=>{
    const check=chat.check, reason=check?.reason, review=chat.id===pending;
    const status=review?"Нужна сверка":!check?"Нет проверки":
      check.reason==="ready"?"Порог достигнут · "+check.count+" из "+chat.threshold:
      check.reason==="threshold"||check.gap&&check.count!=null?"Подтверждено "+check.count+" из "+chat.threshold:
      reasons[check.reason]??"Пропущен";
    const variant:BadgeVariant=review?"danger":reason==="confirmed"?"success":reason==="ready"?"info":reason==="threshold"?"warning":reason?"danger":"neutral";
    return {
      id:chat.id,
      anchor:"chat-"+chats.findIndex(c=>c.id===chat.id),
      name:chat.name,
      sent:sentToday.get(chat.id)??0,
      lastAt:chat.entries.at(-1)?.at??null,
      total:chat.entries.length,
      status, variant,
      detail:check?.count!=null&&chat.threshold!=null&&!review?
        (check.gap?gaps[check.gap]+" · ":"")+"Осталось "+Math.max(0,chat.threshold-check.count):null,
      next:chat.id===nextId?(paused?"Следующий после паузы":"Следующий · "+clock(data.nextAt)):null,
      checkedAt:check?.at
    };
  });
  for(const name of data.waiting??[]){
    rows.push({
      id:"waiting-"+name, anchor:"chat-"+rows.length, name,
      sent:0, lastAt:null, total:0, status:"Ожидает подключения",
      variant:"warning", detail:null, next:null, checkedAt:undefined
    });
  }
  return rows;
}

export function scheduleView(data:Report, now:number):Schedule {
  const active=isActive(data,now), paused=isPaused(data);
  const scheduled=active&&!data.pending&&data.nextAt<(data.run?.end??0);
  const between=scheduled&&data.cursor===0&&data.completedPasses>0;
  return {
    deadline:scheduled?data.nextAt:null,
    frozen:paused&&scheduled?Math.max(0,data.nextAt-(data.pausedAt??now)):null,
    nextCheck:scheduled?(paused?"На паузе":stamp(data.nextAt)):"—",
    nextChat:scheduled?data.current??null:null,
    nextPass:paused?"На паузе":between?stamp(data.nextAt):active&&!data.pending?"После обхода":"—",
    passNote:between?"Старт прохода №"+data.pass:active&&!data.pending?"Пауза после обхода · 30 мин с 00:00 до 06:00, 15 мин в остальное время (Нск)":"",
    progress:active?"Завершено проходов "+data.completedPasses+" · Проверено "+data.cursor+" из "+data.chats.length:"",
    // A continuous run has no stop time to show.
    stop:active&&!data.run?.continuous?" · Остановка в "+stamp(data.run?.end??0):""
  };
}

export function stats(data:Report, now:number) {
  const records=buildRecords(data).filter(record=>!record.auto);
  const today=dayStamp(now);
  const sent=records.filter(record=>record.at&&dayStamp(record.at)===today);
  return {
    sentToday:sent.length,
    chatsToday:new Set(sent.map(record=>record.id)).size+" из "+(data.totalChats??data.chats.length),
    total:records.length,
    scheduler:schedulerLabel(data,now)
  };
}
