import type { Report } from "./report.ts";
import { dayStamp } from "../../lib/format.ts";
import { buildRecords } from "../journal/journal.ts";

export function campaignStats(report: Report, id: number, now: number) {
  const today = dayStamp(now);
  const sent = buildRecords(report).filter(record =>
    !record.auto && (record.campaign ?? 1) === id && record.at && dayStamp(record.at) === today,
  );
  return { sent: sent.length, chats: new Set(sent.map(record => record.id)).size };
}

export function remainingMessages(count: number | undefined, shared: number) {
  return count == null ? 0 : Math.max(25 - count, 10 - shared, 0);
}

export function frozenInterval(nextAt: number, frozenAt?: number) {
  return frozenAt === undefined ? null : Math.max(0, nextAt - frozenAt);
}
