import type { State } from "./scheduler.ts";
import { queues } from "./dual.ts";
import { currentReview } from "./mailing-review.ts";

export const failureLimit = 3;

export function browserInterrupted(error: unknown) {
  return error instanceof Error && /Target page, context or browser has been closed|Target closed|Connection closed|Page crashed|Browser closed|Browser disconnected/i.test(error.message);
}

export function canResumeBrowser(state: State, end: number, now: number, paused: boolean) {
  return !paused && now < end && state.run?.continuous === true && state.run.status === "stopped" &&
    state.run.browserFailure === true && !state.pending && !state.dual?.pending;
}

// A persisted send may have reached MAX. Move just that chat to review before scheduling.
export function isolatePending(state: State) {
  const chatId = state.pending;
  const dual = state.dual;
  if (!chatId || !dual?.pending || !state.journal || !state.run?.continuous) return;
  const review = currentReview(state, chatId);
  if (!review?.version || state.reviews?.[chatId]) return;
  state.reviews ??= {};
  state.reviews[chatId] = { ...review, automatic: true };
  delete state.pending;
  delete dual.pending;
  return chatId;
}

// A completed chat check or a confirmed send ends a streak of failures.
export function consecutiveFailures(previous:number, before:State, after:State) {
  if ((after.journal?.length ?? 0) > (before.journal?.length ?? 0)) return 1;
  if (before.cursor !== after.cursor || before.pass !== after.pass) return 1;
  if (before.dual && after.dual) {
    const prior = queues(before.dual);
    const advanced = queues(after.dual).some((q,index) =>
      q.cursor !== prior[index]?.cursor || q.pass !== prior[index]?.pass
    );
    if (advanced) return 1;
  }
  return previous + 1;
}

// The end of a continuous schedule: the latest moment a Date can represent.
export const forever=8640000000000000;

export function workWindow(now:number, startHour:number, stopHour:number) {
  if(!Number.isInteger(startHour)||!Number.isInteger(stopHour)||startHour<0||stopHour>23||startHour>=stopHour)
    throw Error("Invalid daily hours");
  const hour=3600000, day=24*hour;
  let midnight=Math.floor((now+7*hour)/day)*day-7*hour;
  if(now>=midnight+stopHour*hour) midnight+=day;
  return {start:midnight+startHour*hour,end:midnight+stopHour*hour};
}

export function canRecover(state:State, end:number, now:number) {
  return now<end && !state.pending && state.run?.status!=="stopped" &&
    !(state.run?.status==="finished" && state.run.end===end);
}
