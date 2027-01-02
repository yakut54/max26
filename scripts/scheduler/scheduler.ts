import { randomInt } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";
import { localMinute } from "../admin/admin-model.ts";

type Range = { min: number; max: number };
export type Rules = {
  sendIntervalSeconds: Range;
  messagesBetweenPublications: Range;
};
export type Chat = { id: string; name: string };
export type Counter = {
  anchor:string;
  keys:string[];
  baseline:number;
  observedAt:number;
  gap?: "missing"|"overlap"|"limit"|"unavailable";
};
export type Publication = { key: string; threshold: number; counter?:Counter };
export type Campaign = number;
export type Material = {version:string; text:string; mime:string};
export type Entry = Pick<Publication,"key"|"threshold"> & { chatId:string; at:number|null; source:"snapshot"|"confirmed"; campaign?:Campaign; version?:string };
export type Check = {at:number; reason:string; count?:number; threshold?:number; gap?:Counter["gap"]; shared?:number; retry?:boolean};
export type Visit = Check & {chatId:string; pass:number; campaign?:number};
export type State = {
  autopost?: {paidRetries?:Record<number,number>; busy:boolean; error?:string; retryAt?:number; revision:number; waitingForListing?:boolean};
  dual?:import("./dual.ts").Dual;
  chats: Chat[];
  cursor: number;
  nextAt: number;
  pending?: string;
  reviews?: Record<string,{campaign:Campaign;at:number;version:string;automatic?:boolean;
    attempts?:number;nextAt?:number;reason?:string}>;
  pausedAt?: number;
  history: Record<string, Publication>;
  journal?: Entry[];
  checks?: Record<string, Check>;
  visits?: Visit[];
  pass?: number;
  run?: {status:"running"|"finished"|"stopped"; end:number; continuous?:true; browserFailure?:boolean};
};

export function journalFor(state: State): Entry[] {
  return state.journal ?? Object.entries(state.history).map(([chatId, publication]) => ({
    ...publication, chatId, source:"snapshot",
    at:/^-\d{13}$/.test(publication.key) ? -Number(publication.key) : null
  }));
}
export function restorePublication(state:State,chatId:string,key:string,range:Range) {
  state.journal=journalFor(state);
  const saved=state.journal.findLast(e=>e.chatId===chatId&&e.key===key);
  const threshold=saved?.threshold??randomInt(range.min,range.max+1);
  state.history[chatId]={key,threshold};
  if(!saved) state.journal.push({chatId,key,threshold,source:"snapshot",at:/^-\d{13}$/.test(key)?-Number(key):null});
}

export function updateThresholds(state:State,range:Range,draw=randomInt) {
  if(!Number.isInteger(range.min)||!Number.isInteger(range.max)||range.min<1||range.max<range.min)
    throw Error("Invalid threshold range");
  for(const [chatId,prior] of Object.entries(state.history)){
    if(prior.threshold>=range.min&&prior.threshold<=range.max) continue;
    prior.threshold=draw(range.min,range.max+1);
    const check=state.checks?.[chatId];
    if(!check||check.count===undefined||!["ready","threshold"].includes(check.reason)) continue;
    check.reason=check.count>=prior.threshold?"ready":"threshold";
  }
}

export type Adapter = {
  prepare(chat: Chat, prior?: Publication): Promise<boolean | Omit<Check,"at">>;
  send(chat: Chat, allowed: () => boolean): Promise<string>;
  save(state: State): Promise<void>;
  pauseRequested?(): Promise<boolean>;
};

export function formatTime(now: number): string {
  return new Date(now).toLocaleString("ru-RU", {timeZone:"Asia/Novosibirsk",hourCycle:"h23"}) + " (Новосибирск)";
}

export function nextPassAt(completedAt:number, nextSendAt=0) {
  const pauseMinutes=localMinute(completedAt)<6*60 ? 30 : 15;
  return Math.max(nextSendAt,completedAt+pauseMinutes*60000);
}

export function countAfter(rows: {key:string; incoming:boolean; advertisement:boolean}[], key: string) {
  const start = rows.findIndex(row => row.key === key);
  if (start < 0) return undefined;
  return new Set(rows.slice(start + 1).filter(row => row.incoming && !row.advertisement).map(row => row.key)).size;
}

export async function schedule(state: State, rules: Rules, adapter: Adapter, end: number,
  clock = { now: Date.now, wait: (ms:number) => sleep(ms), draw: randomInt }) {
  const draw = (range: Range) => clock.draw(range.min, range.max + 1);
  if (state.pending || !state.chats.length || new Set(state.chats.map(c => c.id)).size !== state.chats.length)
    throw new Error("Unresolved operation or invalid chat list");
  const allowed = () => clock.now() < end;
  state.journal = journalFor(state);
  state.checks ??= {};
  state.visits ??= [];
  state.pass ??= 1;
  while (allowed()) {
    if(await adapter.pauseRequested?.()){
      if(state.pausedAt===undefined){
        state.pausedAt=clock.now();
        await adapter.save(state);
      }
      await clock.wait(Math.min(1000,Math.max(0,end-clock.now())));
      continue;
    }
    if(state.pausedAt!==undefined){
      state.nextAt=clock.now()+Math.max(0,state.nextAt-state.pausedAt);
      delete state.pausedAt;
      await adapter.save(state);
    }
    const delay = Math.min(end, state.nextAt) - clock.now();
    if (delay > 0) {
      await clock.wait(delay);
      continue;
    }
    const chat = state.chats[state.cursor];
    const result = await adapter.prepare(chat, state.history[chat.id]);
    if(await adapter.pauseRequested?.()) continue;
    state.checks[chat.id] = {at:clock.now(), ...(typeof result === "boolean" ?
      {reason:result ? "ready" : "skipped"} : result)};
    if (result === true) {
      if (!allowed()) break;
      state.pending = chat.id;
      await adapter.save(state);
      if (!allowed()||await adapter.pauseRequested?.()) {
        delete state.pending;
        await adapter.save(state);
        continue;
      }
      const key = await adapter.send(chat, allowed);
      if (!key) throw new Error("Missing confirmation");
      state.history[chat.id] = { key, threshold: draw(rules.messagesBetweenPublications) };
      if (!state.journal.some(entry => entry.chatId===chat.id && entry.key===key)) {
        state.journal.push({...state.history[chat.id], chatId:chat.id, at:clock.now(), source:"confirmed"});
      }
      state.checks[chat.id] = {at:clock.now(), reason:"confirmed"};
      state.nextAt = clock.now() + 1000 * draw(rules.sendIntervalSeconds);
      delete state.pending;
    }
    state.visits.push({...state.checks[chat.id],chatId:chat.id,pass:state.pass});
    state.cursor++;
    if (state.cursor === state.chats.length) {
      state.cursor = 0;
      state.pass++;
      state.nextAt = nextPassAt(clock.now(),state.nextAt);
    }
    await adapter.save(state);
  }
}
