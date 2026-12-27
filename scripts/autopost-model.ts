import { defaultWindow, scheduleState, type Schedule } from "./admin-model.ts";

export type Kind = "listing" | "image" | "link";
export type Source = {id: string; name: string; paused?: boolean; limit?: number};
export type Autopost = Schedule & {
  target: Source;
  sources: Source[];
  links: string[];
  greeting: string;
  cycle: Kind[];
  status: "draft" | "active" | "paused";
  checkedAt?: number;
  activatedAt?: number;
};

export const kindLabels = {
  listing: "Объявление", image: "Картинка", link: "Перепост", greeting: "Приветствие"
};
export const maxPostsPerHour = 30;
export const cycleInterval = (length: number) => Math.ceil(3600000 / length);
export const interval = 6 * 60000;
export const accountInterval = 60000;
export const greetingMinute = 8 * 60 + 2;
export const channel = "/-80020002774296";
export const channelUrl = "https://max.ru/channel_gruzidogruzipereezdKrai";
const prefix = channelUrl + "/";

export function initialAutopost(): Autopost {
  return {
    target: {id: channel, name: "Грузы, пассажиры, подработка: Красноярск • Хакасия • Кызыл"},
    sources: [
      {id:"/-70946073315842",name:"ПОПУТЧИК КРАСНОЯРСК ТЫВА"},
      {id:"/-70664673965336",name:"🚕КЫЗЫЛ-АБАКАН-КРАСНОЯРСК-КЫЗЫЛ🚖"},
      {id:"/-70997954617474",name:"Попутчик Кызыл Абакан Кызыл 1300"},
      {id:"/-77432591629000",name:"Бла-бла-кар Сибирь"},
    ],
    greeting: prefix + "AaKV7o7pTNw",
    links: [
      "AaKr9yLcX-k",
      "AaKrMOwSON0",
      "AaKq4bs0bn4",
      "AaKqyDp2eZ0",
      "AaKqSHQfbrk",
      "AaKn346eRRk",
      "AaKm-NdWNGw",
      "AaKmueVDQro",
      "AaKmuRktKbk",
      "AaKmoogHN48",
      "AaKlHRDeYSI",
      "AaKh_EJqfRk",
      "AaKh9Fk4bEU",
      "AaKdJnKZdPE",
      "AaKcq16BBXU",
      "AaKYau8MAZA",
      "AaKXp3F-Zxk",
      "AaKXlMdzeaI",
      "AaKXF91LRs4",
      "AaKWQ-r_Zc8"
    ].map(id => prefix + id),
    cycle: ["listing","image","listing","link","listing","listing","listing","image","link","listing"],
    ...defaultWindow,
    status: "draft"
  };
}

export type AutoEntry = {
  id: number;
  kind: Kind | "greeting";
  slot: number | null;
  cycleSize?: number;
  plannedAt: number;
  at: number;
  state: "pending" | "confirmed" | "cancelled";
  source: string;
  postUrl?: string;
  sourceUrl?: string;
  fingerprint: string;
  content: string;
  photoCount: number;
};
export type AutoProgress = {
  slot: number;
  nextAt: number;
  greetingDay?: number;
  pending?: AutoEntry;
  error?: string;
};
export type AutoAttempt = {
  at: number;
  slot: number | null;
  kind: Kind | "greeting";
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

export function autoProgress(entries: AutoEntry[], length = 10): AutoProgress {
  const last = entries.find(e => e.state === "confirmed" && e.slot !== null);
  const greeting = entries.find(e => e.state === "confirmed" && e.kind === "greeting");
  return {
    slot: last ? (last.slot! + 1 < length ? last.slot! + 1 : 0) : 0,
    nextAt: last ? last.at + cycleInterval(length) : 0,
    greetingDay: greeting && dayStart(greeting.plannedAt),
    pending: entries.find(e => e.state === "pending")
  };
}

export function autoTiming(config: Autopost, progress: AutoProgress, now: number, accountReady: number) {
  const day = dayStart(now);
  const greetingAt = day + greetingMinute * 60000;
  const greeting = progress.greetingDay === day || now >= greetingAt + 60000 ||
    (config.activatedAt ?? 0) >= greetingAt + 60000
    ? greetingAt + 86400000 : greetingAt;
  const schedule = scheduleState(config, Math.max(now, progress.nextAt, accountReady));
  const ordinary = schedule.open ? Math.max(now, progress.nextAt, accountReady) :
    schedule.next === undefined ? Infinity : Math.max(schedule.next,progress.nextAt,accountReady);
  const reserve = greeting - accountInterval;
  const greetingFirst = ordinary >= reserve;
  return {
    greeting,
    reserved: now >= reserve && now < greeting,
    nextAt: greetingFirst ? Math.max(greeting, accountReady) : ordinary,
    kind: greetingFirst ? "greeting" as const : config.cycle[progress.slot],
    due: config.status === "active" && !progress.pending && now >= accountReady &&
      (greetingFirst ? now >= greeting : now >= ordinary)
  };
}

export function alternatives(kind: Kind): Kind[] {
  if (kind === "listing") return ["listing","image","link"];
  return kind === "image" ? ["image","listing","link"] : ["link","listing","image"];
}
