import { randomInt } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";

type Range = { min: number; max: number };
export type Rules = {
  sendIntervalSeconds: Range;
  iterationIntervalMinutes: Range;
  messagesBetweenPublications: Range;
};
export type Chat = { id: string; name: string };
export type Publication = { key: string; threshold: number };
export type Entry = Publication & { chatId:string; at:number|null; source:"snapshot"|"confirmed" };
export type Check = {at:number; reason:string; count?:number};
export type Visit = Check & {chatId:string; pass:number};
export type State = {
  chats: Chat[];
  cursor: number;
  nextAt: number;
  pending?: string;
  history: Record<string, Publication>;
  journal?: Entry[];
  checks?: Record<string, Check>;
  visits?: Visit[];
  pass?: number;
  run?: {status:"running"|"finished"|"stopped"; end:number};
};

export function journalFor(state: State): Entry[] {
  return state.journal ?? Object.entries(state.history).map(([chatId, publication]) => ({
    ...publication, chatId, source:"snapshot",
    at:/^-\d{13}$/.test(publication.key) ? -Number(publication.key) : null
  }));
}
export type Adapter = {
  prepare(chat: Chat, prior?: Publication): Promise<boolean | Omit<Check,"at">>;
  send(chat: Chat, allowed: () => boolean): Promise<string>;
  save(state: State): Promise<void>;
};

export function formatTime(now: number): string {
  return new Date(now).toLocaleString("ru-RU", {timeZone:"Asia/Novosibirsk",hourCycle:"h23"}) + " (Новосибирск)";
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
    const delay = Math.min(end, state.nextAt) - clock.now();
    if (delay > 0) {
      await clock.wait(delay);
      continue;
    }
    const chat = state.chats[state.cursor];
    const result = await adapter.prepare(chat, state.history[chat.id]);
    state.checks[chat.id] = {at:clock.now(), ...(typeof result === "boolean" ?
      {reason:result ? "ready" : "skipped"} : result)};
    if (result === true) {
      if (!allowed()) break;
      state.pending = chat.id;
      await adapter.save(state);
      if (!allowed()) {
        delete state.pending;
        await adapter.save(state);
        break;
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
      state.nextAt = clock.now() + 60000 * draw(rules.iterationIntervalMinutes);
    }
    await adapter.save(state);
  }
}
