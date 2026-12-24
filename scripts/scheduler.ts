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
export type State = {
  chats: Chat[];
  cursor: number;
  nextAt: number;
  pending?: string;
  history: Record<string, Publication>;
};
export type Adapter = {
  prepare(chat: Chat, prior?: Publication): Promise<boolean>;
  send(chat: Chat, allowed: () => boolean): Promise<string>;
  save(state: State): Promise<void>;
};

export function formatTime(now: number): string {
  return new Date(now).toLocaleString("ru-RU", {timeZone:"Asia/Novosibirsk",hourCycle:"h23"}) + " (Новосибирск)";
}

export function cutoff(now: number): number {
  const local = new Date(now + 7 * 3600000);
  local.setUTCHours(4, 0, 0, 0);
  const end = local.valueOf() - 7 * 3600000;
  return end > now ? end : end + 86400000;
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
  while (allowed()) {
    const delay = Math.min(end, state.nextAt) - clock.now();
    if (delay > 0) {
      await clock.wait(delay);
      continue;
    }
    const chat = state.chats[state.cursor];
    if (await adapter.prepare(chat, state.history[chat.id])) {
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
      state.nextAt = clock.now() + 1000 * draw(rules.sendIntervalSeconds);
      delete state.pending;
    }
    state.cursor++;
    if (state.cursor === state.chats.length) {
      state.cursor = 0;
      state.nextAt = clock.now() + 60000 * draw(rules.iterationIntervalMinutes);
    }
    await adapter.save(state);
  }
}
