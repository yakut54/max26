import type { IconName, StatusTone } from "../ui/types.ts";
import type { Report } from "./report.ts";
import { clock } from "../lib/format.ts";

export type Action = "pause"|"resume";
export type Control = {
  tone:StatusTone;
  text:string;
  button:{action:Action; label:string; icon:IconName; loading:boolean}|null;
  hint:string|null;
};

const actions = {
  pause:{action:"pause", label:"Пауза", icon:"pause"},
  resume:{action:"resume", label:"Продолжить", icon:"play"}
} as const;

export const isPaused = (data:Report) => data.pausedAt!=null||data.pause===true;
export const isActive = (data:Report, now:number) => data.workerOnline!==false&&data.run?.status==="running"&&data.run.end>now;

export const schedulerLabel = (data:Report, now:number) =>
  data.pending?"Нужна сверка":data.run?.status==="stopped"?"Остановлен":isPaused(data)?"Пауза":data.workerOnline===false?"Остановлен":isActive(data,now)?"Работает":"Завершён";

// The pause flag stays set between runs, so the button is offered even when the schedule is over.
export function deriveControl(data:Report|null, requested:Action|null, now:number):Control {
  if(!data) return {tone:"neutral", text:"Нет связи с планировщиком", button:null, hint:null};
  const {pausedAt}=data;
  const stopped=data.run?.status==="stopped", pending=!!data.pending;
  const paused=data.pause===true, frozen=pausedAt!=null;
  const blocked=stopped||pending;
  if(requested) return {tone:"info", text:requested==="pause"?"Ставим паузу…":"Возобновляем…",
    button:blocked?null:{...actions[requested],loading:true}, hint:"Ждём подтверждения от планировщика."};
  if(stopped) return {tone:"neutral", text:"Планировщик остановлен", button:null, hint:"Управление недоступно. Требуется ручная сверка."};
  if(pending) return {tone:"danger", text:"Нужна сверка", button:null, hint:"Отправка не подтверждена. Проверьте чат вручную."};
  if(data.workerOnline===false&&!paused) return {tone:"warning",text:"Планировщик остановлен",
    button:{...actions.resume,loading:false},hint:"Продолжить с сохранённого места."};
  if(paused) return {tone:"warning", text:frozen?"На паузе с "+clock(pausedAt)+" (Нск)":"Пауза запрошена",
    button:{...actions.resume,loading:false},
    hint:frozen?"Очередь и остаток времени шага сохранены.":"Планировщик завершает текущее действие и остановится."};
  if(frozen) return {tone:"info", text:"Возобновление…", button:null, hint:"Планировщик продолжает с сохранённого места."};
  const active=isActive(data,now);
  return {tone:active?"success":"neutral", text:active?"Работает":"Завершён",
    button:{...actions.pause,loading:false}, hint:"Пауза сохраняет очередь и остаток времени шага."};
}
