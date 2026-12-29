import { initialAutopost } from "../autopost/autopost-defaults.ts";
import type { AutoEntry, Source } from "../autopost/autopost-model.ts";

export const time=(clock:string)=>Date.parse("2026-12-27T"+clock+"+07:00");
export const config={...initialAutopost(),status:"active" as const};

export function listing(source: Source, id: number): AutoEntry {
  return {
    id, state: "confirmed", kind: "listing", source: "https://web.max.ru" + source.id,
    slot: id, plannedAt: id, at: id, fingerprint: "", content: "", photoCount: 0,
  };
}
