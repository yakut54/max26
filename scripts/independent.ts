import { processChat, queue, queues, type Adapter } from "./dual.ts";
import {
  dailyLimit,
  destinations,
  sendingAllowed,
  scheduleState,
  type Catalog,
  type Destination,
} from "./admin-model.ts";
import { nextPassAt, type Rules, type State } from "./scheduler.ts";
import { needsDailyCheck } from "./verify.ts";
import { chatCheckEvent } from "./event-model.ts";

// A manually configured limit applies across campaigns, including during a daily rules refresh.
export function placementBlock(chat:Destination,state:State,now:number){
  if(chat.dailyWindow && !sendingAllowed(chat.dailyWindow,now)) return "daily_window";
  if(!chat.dailyWindow && (needsDailyCheck(chat.check,now)||!dailyLimit(chat.check))) return;
  const last=state.journal?.findLast(entry=>entry.chatId===chat.id);
  if(last && (last.at===null || now-last.at<86400000)) return "daily_limit";
}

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
  const lastStatus=new Map<number,string>();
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
        await adapter.log?.({scope:"system",level:"info",stage:"Планировщик",message:"Общая пауза. Все публикации приостановлены"});
      }
      if (changed) await adapter.save(state);
      await clock.wait(1000, true);
      continue;
    }
    if (dual.pausedAt !== undefined) {
      await adapter.log?.({scope:"system",level:"info",stage:"Планировщик",message:"Общая пауза снята"});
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
      const schedule=scheduleState(item,clock.now());
      const status=paused?"Рассылка на паузе":!q.targets?.length?"Нет доступных чатов":
        schedule.reason==="expired"?"Срок рассылки истёк":schedule.reason==="not_started"?"Ожидаем дату начала":
        !schedule.open?"Вне времени отправок":"Рассылка активна";
      if(lastStatus.get(item.id)!==status){
        lastStatus.set(item.id,status);
        await adapter.log?.({scope:"mailing",level:status==="Нет доступных чатов"?"warning":"info",
          campaign:item.id,stage:"Расписание",message:status,detail:item.name});
      }
      if(!paused && q.targets?.length && schedule.open) enabled.push(item);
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
    const q = queue(dual, next.id);
    // Give a due daily placement priority without losing the position of the regular round.
    const priority=config.chats.find(c=>c.dailyWindow && q.targets!.includes(c.id) &&
      !placementBlock(c,state,now) &&
      (q.checks[c.id]?.reason==="daily_window" || (q.checks[c.id]?.at??-Infinity)+600000<=now));
    // A round break may delay a normal check. A daily placement still respects both send intervals.
    const due=priority ? Math.min(q.nextAt??0,(q.lastSent??-Infinity)+next.max*60000) : q.nextAt??0;
    if(Math.max(dual.nextAt,due)>now){
      await clock.wait(1000);
      continue;
    }
    const chat = state.chats.find((c) => c.id === (priority?.id ?? q.targets![q.cursor]))!;
    const window=config.chats.find(c=>c.id===chat.id)?.dailyWindow;
    const inWindow=!window||sendingAllowed(window,now);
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
        const reason=placementBlock(destination,state,clock.now());
        if(reason){
          await adapter.log?.(chatCheckEvent(id,target,q.pass,{reason}));
          return {reason};
        }
        const first = await adapter.prepare(target,id);
        if (first.reason!=="incomplete" && first.reason!=="feed_changed"){
          await adapter.log?.(chatCheckEvent(id,target,q.pass,first));
          return first;
        }
        const record = (check:typeof first, retry:boolean) => {
          const visit={...check,at:clock.now(),chatId:target.id,campaign:id,pass:q.pass,retry};
          state.visits=[...(state.visits??[]).slice(-99),visit];
          q.checks[target.id]=visit;
        };
        record(first,true);
        await adapter.save(state);
        await adapter.log?.(chatCheckEvent(id,target,q.pass,{...first,retry:true}));
        for(let i=0;i<2;i++) {
          await clock.wait(1000,true);
          if (clock.now()>=end || !sendingAllowed(next,clock.now()) || await adapter.pausedAll?.() ||
              await adapter.paused(id) || (await load()).revision!==revision) return first;
        }
        const second=await adapter.prepare(target,id);
        record(second,false);
        await adapter.log?.(chatCheckEvent(id,target,q.pass,second));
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
      () => sendingAllowed(next, clock.now()) && (!window || !inWindow || sendingAllowed(window,clock.now())),
    );
    if (!processed) continue;
    if(chat.id!==q.targets![q.cursor]){
      await adapter.save(state);
      continue;
    }
    q.cursor++;
    if (q.cursor >= q.targets!.length) {
      await adapter.log?.({scope:"mailing",level:"info",campaign:next.id,stage:"Обход",
        message:"Обход №"+q.pass+" завершён",detail:"Чатов "+q.targets!.length});
      q.cursor = 0;
      q.pass++;
      q.nextAt = nextPassAt(clock.now(), q.nextAt);
    }
    await adapter.save(state);
  }
}
