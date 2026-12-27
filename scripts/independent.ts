import { processChat, queue, queues, type Adapter } from "./dual.ts";
import {
  dailyLimit,
  destinations,
  sendingAllowed,
  type Catalog,
} from "./admin-model.ts";
import { nextPassAt, type Rules, type State } from "./scheduler.ts";
import { needsDailyCheck } from "./verify.ts";

type Clock = {
  now: () => number;
  // An idle wait leaves the MAX page alone: no campaign is active at that moment.
  wait: (ms: number, idle?: boolean) => Promise<unknown>;
  draw: (min: number, max: number) => number;
};
// After this age the process restarts itself at the first moment without an active campaign.
const restartAfter = 20 * 3600000;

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

// Returns "restart" when the process has grown old and no campaign is active. The worker then starts
// a new process at once, so every day begins from a fresh one, as it did with the daily window.
export async function scheduleIndependent(
  state: State,
  rules: Rules,
  adapter: Adapter,
  end: number,
  clock: Clock,
  load: () => Promise<Catalog>,
): Promise<"restart" | undefined> {
  const dual = state.dual!;
  if (state.pending || !dual) throw Error("Unresolved state");
  const started = clock.now();
  let revision = -1;
  while (clock.now() < end) {
    const config = await load();
    let changed = revision !== config.revision;
    if (changed) {
      syncQueues(state, config, clock);
      revision = config.revision;
    }
    if (await adapter.pausedAll?.()) {
      if (dual.pausedAt === undefined) {
        dual.pausedAt = clock.now();
        changed = true;
      }
      if (changed) await adapter.save(state);
      await clock.wait(1000, true);
      continue;
    }
    if (dual.pausedAt !== undefined) {
      const frozen = dual.pausedAt;
      for (const q of queues(dual))
        q.nextAt = clock.now() + Math.max(0, (q.nextAt ?? 0) - frozen);
      dual.nextAt = clock.now() + Math.max(0, dual.nextAt - frozen);
      delete dual.pausedAt;
      changed = true;
    }
    const enabled = [];
    for (const item of config.campaigns) {
      if (item.status !== "active") continue;
      const q = queue(dual, item.id);
      const paused = await adapter.paused(item.id);
      if (paused !== (q.pausedAt !== undefined)) {
        q.pausedAt = paused ? clock.now() : undefined;
        changed = true;
      }
      // A campaign works only inside its lifetime and its daily sending time.
      if (
        !paused &&
        destinations(config, item).length &&
        sendingAllowed(item, clock.now())
      )
        enabled.push(item);
    }
    const next = enabled.sort((a, b) => {
      const left = queue(dual, a.id),
        right = queue(dual, b.id);
      return (
        (left.nextAt ?? 0) - (right.nextAt ?? 0) ||
        (left.lastSent ?? -1) - (right.lastSent ?? -1)
      );
    })[0];
    if (next && next.id !== dual.active) {
      dual.active = next.id;
      changed = true;
    }
    if (changed) await adapter.save(state);
    const now = clock.now();
    if (config.autopost?.status === "active" && await adapter.autopost?.(config.autopost,now,revision)) {
      await clock.wait(1000,true);
      continue;
    }
    if (!next) {
      // Nothing is active: wait without touching MAX. An old process starts anew from here.
      if (now - started >= restartAfter && config.autopost?.status!=="active") return "restart";
      await clock.wait(1000, true);
      continue;
    }
    if (Math.max(dual.nextAt, queue(dual, next.id).nextAt ?? 0) > now) {
      await clock.wait(1000);
      continue;
    }
    const q = queue(dual, next.id);
    const chat = state.chats.find((c) => c.id === q.targets![q.cursor])!;
    const scoped = {
      ...rules,
      sendIntervalSeconds: { min: next.min * 60, max: next.max * 60 },
    };
    const guarded: Adapter = {
      ...adapter,
      paused: async (id: number) =>
        (await adapter.paused(id)) || (await load()).revision !== revision,
      prepare: async (target, id) => {
        const destination = config.chats.find((c) => c.id === target.id)!;
        if (
          !needsDailyCheck(destination.check, clock.now()) &&
          dailyLimit(destination.check)
        ) {
          const last = state.journal?.findLast(
            (entry) => entry.chatId === target.id,
          );
          if (last && (last.at === null || clock.now() - last.at < 86400000))
            return { reason: "daily_limit" };
        }
        const first = await adapter.prepare(target,id);
        if (first.reason!=="incomplete" && first.reason!=="feed_changed") return first;
        const record = (check:typeof first, retry:boolean) => {
          const visit={...check,at:clock.now(),chatId:target.id,campaign:id,pass:q.pass,retry};
          state.visits=[...(state.visits??[]).slice(-99),visit];
          q.checks[target.id]=visit;
        };
        record(first,true);
        await adapter.save(state);
        for(let i=0;i<2;i++) {
          await clock.wait(1000,true);
          if (clock.now()>=end || !sendingAllowed(next,clock.now()) || await adapter.pausedAll?.() ||
              await adapter.paused(id) || (await load()).revision!==revision) return first;
        }
        const second=await adapter.prepare(target,id);
        record(second,false);
        return second;
      },
    };
    // The schedule is checked again right before the send: a closing time stops an unfinished one.
    const processed = await processChat(
      state,
      scoped,
      guarded,
      chat,
      next.id,
      end,
      clock.now,
      clock.draw,
      () => sendingAllowed(next, clock.now()),
    );
    if (!processed) continue;
    q.cursor++;
    if (q.cursor >= q.targets!.length) {
      q.cursor = 0;
      q.pass++;
      q.nextAt = nextPassAt(clock.now(), q.nextAt);
    }
    await adapter.save(state);
  }
}
