import { outstanding, paidTiming, splitSchedule, type RetryTimes } from "./paid-queue.ts";
import { scheduleState, type Schedule } from "../admin/admin-model.ts";

export type Kind = "listing" | "image" | "link";
export type PostKind = Kind | "greeting" | "banner" | "scheduled";
export type ScheduledPost = { url: string; at: number; daily?: boolean };
export type PostPreview = { text:string; thumbnails:string[] };
export type Source = { id: string; name: string; paused?: boolean };
export type Autopost = Schedule & {
  target: Source;
  sources: Source[];
  links: string[];
  greeting: string;
  banner?: string;
  bannerEnabledAt?: number;
  scheduled?: ScheduledPost[];
  cycle: Kind[];
  listingReplacement?: "image" | "link";
  periodHours?: number;
  status: "draft" | "active" | "paused";
  checkedAt?: number;
  activatedAt?: number;
};

export const kindLabels = {
  listing: "Объявление",
  image: "Картинка",
  link: "Перепост",
  greeting: "Приветствие",
  banner: "Здесь могла бы быть ваша реклама",
  scheduled: "Пост по расписанию",
};
export const maxPostsPerCycle = 30;
export const maxPeriodHours = 5;
export const cycleInterval = (length: number, periodHours = 1) => Math.ceil(periodHours * 3600000 / length);
export function validatePeriodHours(hours:number) {
  if(!Number.isInteger(hours) || hours<1 || hours>maxPeriodHours)
    throw Error("Выберите период от 1 до 5 часов.");
  return hours;
}
export const interval = 6 * 60000;
export const accountInterval = 60000;
export const greetingMinute = 8 * 60 + 2;
export const bannerMinute = 14 * 60 + 2;
export const channel = "/-80020002774296";
export const channelUrl = "https://max.ru/channel_gruzidogruzipereezdKrai";
export const prefix = channelUrl + "/";
export const dailyBanner = prefix + "AaK1eCsbP64";

export type AutoEntry = {
  id: number;
  kind: PostKind;
  slot: number | null;
  cycleSize?: number;
  plannedKind?: PostKind;
  checks?: string[];
  plannedAt: number;
  at: number;
  state: "pending" | "confirmed" | "cancelled" | "unconfirmed";
  reviewAt?: number;
  source: string;
  postUrl?: string;
  sourceUrl?: string;
  originalText?: string;
  fingerprint: string;
  content: string;
  photoCount: number;
};
export type AutoProgress = {
  slot: number;
  nextAt: number;
  greetingDay?: number;
  bannerDay?: number;
  pending?: AutoEntry;
  error?: string;
  waitingForListing?: boolean;
  paidRetries?: RetryTimes;
  occupied?: number[];
};
export type AutoAttempt = {
  at: number;
  plannedKind?: PostKind;
  cycleSize?: number;
  checks?: string[];
  slot: number | null;
  kind: PostKind;
  result: "confirmed" | "failed" | "pending" | "skipped";
  reason?: string;
  retryAt?: number;
};
export type AutoReport = {
  attempts?: AutoAttempt[];
  progress: AutoProgress;
  entries: AutoEntry[];
  pictures: number;
  usedPictures: number;
  usedLinks: number;
  busy: boolean;
};

export function dayStart(at: number) {
  return Math.floor((at + 7 * 3600000) / 86400000) * 86400000 - 7 * 3600000;
}

export function originalPostUrl(entry: AutoEntry) {
  if (entry.kind === "image") return undefined;
  return entry.kind === "listing" ? entry.sourceUrl : entry.source;
}

export function completedPositions(entries: AutoEntry[], current: number) {
  const completed = new Map<number, AutoEntry>();
  if (current === 0) return completed;
  for (const entry of entries) {
    if (!processed(entry) || entry.slot === null) continue;
    if (entry.slot !== current - 1) break;
    completed.set(entry.slot, entry);
    current--;
    if (current === 0) break;
  }
  return completed;
}

const processed = (entry:AutoEntry) => entry.state==="confirmed" || entry.state==="unconfirmed";
export function autoProgress(entries: AutoEntry[], length = 10, periodHours = 1): AutoProgress {
  const last = entries.find((e) => processed(e) && e.slot !== null);
  const greeting = entries.find(e => processed(e) && e.kind === "greeting");
  const banner = entries.find((e) => processed(e) && e.kind === "banner");
  return {
    slot: last ? (last.slot! + 1 < length ? last.slot! + 1 : 0) : 0,
    nextAt: last ? last.at + cycleInterval(length, periodHours) : 0,
    greetingDay: greeting && dayStart(greeting.plannedAt),
    bannerDay: banner && dayStart(banner.plannedAt),
    occupied: outstanding(entries),
    pending: entries.find((e) => e.state === "pending"),
  };
}

export function upcomingPosts(posts: ScheduledPost[] | undefined, now: number) {
  return splitSchedule(posts, dayStart(now)).queue;
}

export function autoTiming(
  config: Autopost,
  progress: AutoProgress,
  now: number,
  accountReady: number,
) {
  const day = dayStart(now);
  const greetingAt = day + greetingMinute * 60000;
  const greeting = !config.greeting ? Infinity :
    progress.greetingDay === day ||
    now >= greetingAt + 60000 ||
    (config.activatedAt ?? 0) >= greetingAt + 60000
      ? greetingAt + 86400000
      : greetingAt;
  const bannerAt = day + bannerMinute * 60000;
  const banner = !config.banner ? Infinity :
    progress.bannerDay === day || (config.bannerEnabledAt ?? config.activatedAt ?? 0) > bannerAt
      ? bannerAt + 86400000 : bannerAt;
  const earliest = Math.max(now, progress.nextAt, accountReady);
  const schedule = scheduleState(config, earliest);
  const window = schedule.open ? scheduleState(config, earliest + accountInterval) : schedule;
  const ordinary = window.open
    ? earliest
    : window.next === undefined
      ? Infinity
      : Math.max(window.next, progress.nextAt, accountReady);
  const queue = upcomingPosts(config.scheduled, now).filter(post => !progress.occupied?.includes(post.at));
  const paid = paidTiming(queue, now, progress.paidRetries);
  const priority = paid?.priority ?? false;
  const fixed = priority ? paid!.ready : Math.min(greeting, banner, paid?.ready ?? Infinity);
  const reserve = fixed - accountInterval;
  const fixedFirst = priority || Number.isFinite(fixed) && ordinary >= reserve;
  const kind: PostKind = !fixedFirst ? config.cycle[progress.slot] :
    priority ? "scheduled" : fixed === greeting ? "greeting" : fixed === banner ? "banner" : "scheduled";
  const scheduled = kind === "scheduled" ? paid?.post : undefined;
  const nextAt = fixedFirst ? Math.max(fixed, accountReady) : ordinary;
  return {
    priority,
    greeting,
    banner,
    scheduled: kind === "scheduled" ? scheduled : undefined,
    plannedAt: scheduled?.at ?? (fixedFirst ? fixed : nextAt),
    reserved: priority ? now < nextAt : now >= reserve && now < fixed,
    nextAt,
    kind,
    due:
      config.status === "active" &&
      !progress.pending &&
      now >= accountReady &&
      now >= nextAt,
  };
}

export function alternatives(kind: Kind, replacement?: Autopost["listingReplacement"]): Kind[] {
  if (kind === "listing") return replacement ? ["listing", replacement] : ["listing"];
  return kind === "image"
    ? ["image", "listing", "link"]
    : ["link", "listing", "image"];
}
