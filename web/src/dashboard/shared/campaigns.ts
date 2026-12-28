import type { ChatReport, Report } from "./report.ts";
import { destinations } from "../../../../scripts/admin/admin-model.ts";

export function active(report?: Report | null) {
  return (
    report?.config?.campaigns
      .filter((c) => c.status === "active")
      .map((c) => c.id) ?? [1, 2]
  );
}
export function targetIds(report: Report, id: number) {
  const item = report.config?.campaigns.find((c) => c.id === id);
  return item && report.config
    ? destinations(report.config, item)
    : report.chats.map((c) => c.id);
}
export function checkFor(report: Report, chat: ChatReport, id: number) {
  return (
    report.queues?.[id]?.checks[chat.id] ??
    (id === 1 ? chat.check : id === 2 ? chat.second : undefined)
  );
}
