import { Banner, Button, Icon } from "../../ui/index.ts";
import { stamp } from "../../lib/format.ts";
import { failureNotice, needsReview } from "../shared/control.ts";
import { useControl } from "../shared/hooks.ts";
import { buildRecords } from "../journal/journal.ts";
import styles from "../Dashboard.module.css";
import { AutopostCard } from "../autopost/AutopostCard.tsx";
import { pageUrl } from "../navigation.ts";
import { permitted } from "../../../../scripts/admin/admin-model.ts";
import type { PageProps } from "../Dashboard.tsx";
import { CampaignCard } from "./CampaignCard.tsx";

export function Overview({report,campaigns,showAuto,navigate,online,now,locked,globalControl}:PageProps & {
  locked:boolean;
  globalControl:ReturnType<typeof useControl>;
}) {
  const unavailable =
    report?.config?.chats.filter(
      (c) => !c.archived && !c.disabled && !permitted(c),
    ).length ?? 0;
  const stopping = !!(
    report?.pauseAll &&
    report.dual?.pausedAt == null &&
    report.run?.status === "running"
  );
  const globalAction = report?.pauseAll ? "resume" : "pause";
  const records = report ? buildRecords(report) : [];
  const latest = records.find(
    (record) =>
      record.source === "confirmed" &&
      (!record.auto || record.auto.state === "confirmed"),
  );
  return (
  <>
    {online && report.workerFailure && !needsReview(report) && (
      <Banner tone="warning">{failureNotice(report)}</Banner>
    )}
    {unavailable > 0 && (
      <Button
        variant="plain"
        className={styles.alert}
        onClick={() => {
          navigate("#chats/manage");
        }}
      >
        Требуют проверки в MAX · {unavailable}. Открыть управление
        чатами
      </Button>
    )}
    {report.dual && (
      <div className={styles.global}>
        <span role="status">
          {stopping || globalControl.requested === "pause"
            ? "Останавливаем все публикации…"
            : globalControl.requested === "resume" ||
                (!report.pauseAll && locked)
              ? "Возобновляем…"
              : report.pauseAll
                ? "Общая пауза"
                : ""}
        </span>
        <Button
          variant={report.pauseAll ? "success" : "primary"}
          icon={<Icon name={report.pauseAll ? "play" : "pause"} />}
          disabled={
            !online ||
            stopping ||
            needsReview(report) ||
            report.run?.status === "stopped" ||
            (!report.pauseAll && locked) ||
            (report.pauseAll && !!report.pending)
          }
          loading={!!globalControl.requested}
          onClick={() => globalControl.run(globalAction)}
        >
          {report.pauseAll
            ? "Снять общую паузу"
            : "Приостановить все"}
        </Button>
      </div>
    )}
    {!campaigns.length && (
      <p>
        Нет активных рассылок. Создайте или запустите рассылку в
        разделе «Рассылки».
      </p>
    )}
    <div className={styles.cards}>
      {showAuto && (
        <AutopostCard report={report} online={online} now={now} locked={locked} />
      )}
      {campaigns.map((id) => (
        <CampaignCard
          key={id}
          id={id}
          report={report}
          online={online}
          now={now}
          locked={locked}
        />
      ))}
    </div>
    {latest && (
      <Button
        variant="plain"
        className={styles.last}
        onClick={() =>
          navigate(pageUrl("Журнал",latest.auto?{campaign:"auto"}:{chatId:latest.id}))
        }
      >
        <small>
          Последняя отправка ·{" "}
          {latest.auto
            ? "Автопостинг"
            : "Рассылка " + (latest.campaign ?? 1)}
        </small>
        <b>{latest.name}</b>
        <span>{stamp(latest.at)}</span>
      </Button>
    )}
  </>
  );
}
