import {
  accountInterval,
  cycleInterval,
  type AutoProgress,
  type PostKind,
} from "../../../../scripts/autopost/autopost-model.ts";

export type CycleTiming = {
  kind: PostKind;
  nextAt: number;
};

export type CycleTime =
  | { kind: "estimate"; at: number }
  | { kind: "search"; at: number }
  | { kind: "unknown" };

export type CycleTimeContext = {
  timing: CycleTiming;
  progress: AutoProgress;
  now: number;
  periodHours: number;
  length: number;
  enabled: boolean;
  scheduleOpen: boolean;
};

const fixedKinds = new Set<PostKind>(["greeting", "banner", "scheduled"]);

export function cycleTimeFor(context: CycleTimeContext, index: number, current: number): CycleTime {
  if (index < current) return { kind: "unknown" };
  if (!context.enabled || !context.scheduleOpen || context.progress.pending) return { kind: "unknown" };
  if (!context.length || context.length < 1 || !Number.isFinite(context.timing.nextAt)) {
    return { kind: "unknown" };
  }
  if (context.progress.waitingForListing) {
    if (index === current && context.timing.kind === "listing") {
      return { kind: "search", at: Math.max(context.timing.nextAt, context.now) };
    }
    return { kind: "unknown" };
  }
  const interval = cycleInterval(context.length, context.periodHours);
  const first = fixedKinds.has(context.timing.kind)
    ? Math.max(context.timing.nextAt + accountInterval, context.progress.nextAt, context.now)
    : Math.max(context.timing.nextAt, context.now);
  const at = first + (index - current) * interval;
  return Number.isFinite(at) ? { kind: "estimate", at } : { kind: "unknown" };
}
