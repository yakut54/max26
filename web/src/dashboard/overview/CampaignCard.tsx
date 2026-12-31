import { Button } from "../../ui/index.ts";
import { isActive, needsReview } from "../shared/control.ts";
import { PublicationCard, PublicationControl } from "../shared/PublicationCard.tsx";
import { useMailingControl } from "../shared/hooks.ts";
import { campaignStats } from "../shared/summary.ts";
import type { Report } from "../shared/report.ts";
import { crossesMidnight, minutesLabel, scheduleLabel, scheduleState } from "../../../../scripts/admin/admin-model.ts";
import { dailyBannerVersion } from "../../../../scripts/admin/banners.ts";
import { targetIds } from "../shared/campaigns.ts";
import { campaignTimer } from "./CampaignTimer.tsx";

const labels: Record<number, string> = {
  1: "Объявления",
  2: "Реклама и тарифы",
};

export function CampaignCard({
  id,
  report,
  online,
  now,
  locked,
}: {
  id: number;
  report: Report;
  online: boolean;
  now: number;
  locked: boolean;
}) {
  const second = id === 2;
  const enabled = !second || !!report.dual;
  const item = report.config?.campaigns.find((c) => c.id === id);
  const targets = targetIds(report, id);
  const scheduled = report.queues?.[id];
  const nextAt = Math.max(scheduled?.nextAt ?? 0, report.nextAt);
  const queue = scheduled ?? (second ? report.dual?.second : report);
  const { data, view, run } = useMailingControl(report, id, online, now);
  const button = view.button;
  const sending =
    online &&
    report.pending &&
    !needsReview(report) &&
    (report.dual?.pending ?? 1) === id;
  const running = enabled && isActive(report, now);
  const current =
    running &&
    !locked &&
    !data?.pause &&
    !queue?.pausedAt &&
    (report.dual?.active ?? 1) === id;
  const stats = campaignStats(report, id, now);
  const version = item?.bannerMode==="daily" && !sending
    ? dailyBannerVersion(item,now) : report.dual?.versions[id] ?? item?.version;
  const cursor = queue?.cursor ?? 0;
  const paused = !!data?.pause || !!queue?.pausedAt;
  const frozenAt = report.dual?.pausedAt;
  const end = report.run?.end ?? 0;
  // The schedule of the campaign: its lifetime and its daily sending time.
  const schedule = item
    ? scheduleState(item, now)
    : { open: true as const, reason: undefined, next: undefined };
  const open = schedule.open;
  const showTimer =
    running &&
    online &&
    !!targets.length &&
    !sending &&
    !needsReview(report) &&
    schedule.reason !== "expired";
  const status = !enabled
    ? "Подготовлена"
    : sending
      ? "Отправляем…"
      : locked && !paused
        ? report.dual?.pausedAt != null
          ? "На общей паузе"
          : "Останавливается…"
        : data?.pause && !queue?.pausedAt && running
          ? "Останавливается…"
          : data?.pause
            ? "На паузе"
            : running && schedule.reason === "not_started"
              ? "Стартует"
              : schedule.reason === "expired"
                ? "Срок истёк"
                : !targets.length
                  ? "Нет доступных чатов"
                  : running && online && !open
                    ? "Вне времени отправок"
                    : running && online && nextAt > now
                      ? "Ожидает интервала"
                      : current && online
                        ? "Работает"
                        : running && online && !queue?.pausedAt
                          ? "В очереди"
                          : view.text;
  return (
    <PublicationCard
      title={"Рассылка " + id}
      subtitle={item?.name ?? labels[id]}
      image={{
        src: "/banner/" + (version ?? id),
        alt: "Баннер рассылки " + id,
      }}
      status={status}
      tone={
        !enabled ||
        [
          "Следующая в очереди",
          "Ожидает интервала",
          "Нет доступных чатов",
          "Вне времени отправок",
          "Стартует",
          "Срок истёк",
        ].includes(status)
          ? "neutral"
          : sending
            ? "info"
            : locked
              ? "warning"
              : view.tone
      }
      metrics={[
        { label: "Отправлено сегодня", value: stats.sent },
        {
          label: "Чатов сегодня",
          value:
            stats.chats +
            " из " +
            (item?.targets.length ?? targets.length),
        },
      ]}
      detail={{
        label: sending ? "Отправляем в" : "Следующий чат",
        value: sending
          ? report.chats.find((chat) => chat.id === report.pending)?.name
          : enabled
            ? (report.chats.find((c) => c.id === targets[cursor])?.name ?? "—")
            : "—",
      }}
      progress={
        targets.length
          ? {
              label: "Обход №" + (queue?.pass ?? 1),
              value: cursor,
              max: targets.length,
              "aria-label": "Проверено чатов в рассылке " + id,
            }
          : undefined
      }
      timer={showTimer ? campaignTimer({
        item,id,now,nextAt,frozenAt,end,schedule,locked,paused,current,
      }) : undefined}
      control={
        button && enabled ? (
          <PublicationControl
            title={"Рассылка " + id}
            action={button.action}
            loading={button.loading}
            disabled={
              locked || (button.action === "resume" && !!report.pending)
            }
            onClick={() => run(button.action)}
          />
        ) : !enabled ? (
          <Button disabled>Ожидает запуска</Button>
        ) : undefined
      }
    >
      {item && <small>Отправка · {scheduleLabel(item)}{crossesMidnight(item) ? " следующего дня" : ""} · Интервал {minutesLabel(item)}</small>}
      <small>Нужно 25 чужих сообщений для первой отправки и между отправками этой рассылки. После любого нашего поста в чате нужно минимум 10 чужих сообщений.</small>
    </PublicationCard>
  );
}
