import { queue } from "./dual.ts";
import { bannerVersions } from "../admin/banners.ts";
import { dailyLimit, destinations, sendingAllowed, type Catalog, type Destination, type Mailing } from "../admin/admin-model.ts";
import { type State } from "./scheduler.ts";
import { needsDailyCheck } from "../max/chat-rules.ts";

export function placementBlock(chat:Destination,state:State,now:number,campaign:number){
  if(chat.dailyWindow && !sendingAllowed(chat.dailyWindow,now)) return "daily_window";
  if(!chat.dailyWindow && (needsDailyCheck(chat.check,now)||!dailyLimit(chat.check))) return;
  const last=state.journal?.findLast(entry=>entry.chatId===chat.id &&
    (!chat.dailyWindow?.perCampaign || entry.campaign===undefined || entry.campaign===campaign));
  if(last && (last.at===null || now-last.at<86400000))
    return chat.dailyWindow?.perCampaign ? "daily_campaign_limit" : "daily_limit";
}

export type Clock = {
  now: () => number;
  // An idle wait leaves the MAX page alone: no campaign is active at that moment.
  wait: (ms: number, idle?: boolean) => Promise<unknown>;
  draw: (min: number, max: number) => number;
};

export function nextCheck(state:State, config:Catalog, enabled:Mailing[], now:number) {
  const dual = state.dual!;
  const checks = enabled.map(item => {
    const q = queue(dual, item.id);
    const priority = config.chats.find(chat => chat.dailyWindow && q.targets!.includes(chat.id) &&
      !state.reviews?.[chat.id] && !placementBlock(chat,state,now,item.id) &&
      (q.checks[chat.id]?.reason==="daily_window" || (q.checks[chat.id]?.at??-Infinity)+600000<=now));
    // A daily placement can shorten the round break, but must respect the mailing interval.
    const due = priority ? Math.min(q.nextAt??0,(q.lastSent??-Infinity)+item.max*60000) : q.nextAt??0;
    return {item,priority,due};
  });
  const ready = checks.filter(check => check.due <= now).sort((a,b) => a.item.id-b.item.id);
  if (!ready.length) return checks.sort((a,b) => a.due-b.due)[0];
  // Yield after every completed chat, even when there was nothing to send.
  return ready.find(check => check.item.id > (dual.lastChecked ?? 0)) ?? ready[0];
}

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
    if (dual.pending !== item.id) {
      if (item.bannerMode !== "random" || !q.nextBanner || !bannerVersions(item).includes(q.nextBanner))
        delete q.nextBanner;
      dual.versions[item.id] = q.nextBanner ?? item.version;
    }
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
