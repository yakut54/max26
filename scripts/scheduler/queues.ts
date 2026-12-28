import { queue } from "./dual.ts";
import { dailyLimit, destinations, sendingAllowed, type Catalog, type Destination } from "../admin/admin-model.ts";
import { type State } from "./scheduler.ts";
import { needsDailyCheck } from "../max/chat-rules.ts";

// A manually configured limit applies across campaigns, including during a daily rules refresh.
export function placementBlock(chat:Destination,state:State,now:number){
  if(chat.dailyWindow && !sendingAllowed(chat.dailyWindow,now)) return "daily_window";
  if(!chat.dailyWindow && (needsDailyCheck(chat.check,now)||!dailyLimit(chat.check))) return;
  const last=state.journal?.findLast(entry=>entry.chatId===chat.id);
  if(last && (last.at===null || now-last.at<86400000)) return "daily_limit";
}

export type Clock = {
  now: () => number;
  // An idle wait leaves the MAX page alone: no campaign is active at that moment.
  wait: (ms: number, idle?: boolean) => Promise<unknown>;
  draw: (min: number, max: number) => number;
};

export function syncQueues(state: State, config: Catalog, clock: Clock) {
  const dual = state.dual!;
  const retained = new Set(config.campaigns.map(item => item.id));
  for (const key of Object.keys(dual.versions)) {
    const id = Number(key);
    if (retained.has(id)) continue;
    queue(dual,id).targets=[];
    delete dual.versions[id];
  }
  for (const chat of config.chats) {
    if (!chat.id.startsWith("/-")) continue;
    const saved = state.chats.find((item) => item.id === chat.id);
    if (saved) saved.name = chat.name;
    else state.chats.push({ id: chat.id, name: chat.name });
  }
  for (const item of config.campaigns) {
    const q = queue(dual, item.id);
    const previous = q.targets ?? state.chats.map((chat) => chat.id);
    const targets = item.status === "active" ? destinations(config, item) : [];
    const next = [
      ...previous.slice(q.cursor),
      ...previous.slice(0, q.cursor),
    ].find((key) => targets.includes(key));
    q.cursor = next ? targets.indexOf(next) : 0;
    q.targets = targets;
    dual.versions[item.id] = item.version;
    const interval = item.min + "-" + item.max;
    if (q.interval !== interval) {
      const last = state.journal?.findLast(
        (e) => (e.campaign ?? 1) === item.id && e.source === "confirmed",
      );
      q.lastSent = last?.at ?? undefined;
      q.nextAt =
        q.lastSent === undefined
          ? 0
          : q.lastSent + clock.draw(item.min * 60, item.max * 60 + 1) * 1000;
      q.interval = interval;
    }
  }
}
