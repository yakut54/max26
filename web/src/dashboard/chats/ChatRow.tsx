import { Badge, Button, Icon } from "../../ui/index.ts";
import { stamp } from "../../lib/format.ts";
import { needsReview } from "../shared/control.ts";
import type { Check, ChatReport, Report } from "../shared/report.ts";
import styles from "../Dashboard.module.css";
import { dailyLabel, windowLabel } from "../../../../scripts/admin/admin-model.ts";
import { active, targetIds, checkFor } from "../shared/campaigns.ts";
import { remainingMessages } from "../shared/summary.ts";

export const reasons: Record<string, string> = {
  material_unavailable: "Баннер недоступен",
  daily_limit: "Не чаще раза в сутки",
  daily_campaign_limit: "Уже отправлено за 24 часа",
  daily_window: "Вне времени отправки в чат",
  wrong_chat: "Проверьте адрес чата",
  access_unknown: "Не удалось проверить доступ",
  incomplete: "История неполная",
  feed_changed: "Лента изменилась. Отправка пропущена",
  newer_publication: "Обнаружен новый пост",
  review_absent: "Поста нет. Чат возвращён в очередь",
  draft: "Есть черновик",
  pinned_links: "Ограничение ссылок",
  editor: "Редактор недоступен",
  previous: "Найдена публикация",
  confirmed: "Отправлено",
  ready: "Готово",
  threshold: "Ожидание",
  shared: "Ожидание",
};
export const review = (check?: Check) =>
  !!check &&
  [
    "wrong_chat",
    "access_unknown",
    "incomplete",
    "feed_changed",
    "draft",
    "editor",
    "newer_publication",
    "pinned_links",
  ].includes(check.reason);

function progress(
  check: Check | undefined,
  shared: number | undefined,
  enabled: boolean,
) {
  if (!enabled) return <span>Не запущена</span>;
  if (!check) return <span>Нет проверки</span>;
  const count = check.count ?? (check.reason === "confirmed" ? 0 : undefined);
  const common = shared ?? 10;
  const remaining = remainingMessages(count, common);
  const ready = check.reason === "ready" && common >= 10;
  const recheck =
    check.retry ||
    (check.reason === "incomplete" && count === 25 && !check.gap);
  return (
    <div className={styles.cell}>
      {count != null && <b>{count}/25</b>}
      <Badge
        variant={
          recheck
            ? "warning"
            : review(check)
              ? "danger"
              : ready
                ? "success"
                : "neutral"
        }
      >
        {recheck
          ? "Повторная проверка перед отправкой"
          : review(check)
            ? reasons[check.reason]
            : remaining
              ? "Осталось " + remaining
              : (reasons[check.reason] ?? "Нет проверки")}
      </Badge>
      {check.gap && check.reason !== "incomplete" && (
        <small>История неполная</small>
      )}
      <small>{stamp(check.at)}</small>
    </div>
  );
}

export function ChatRow({
  chat,
  report,
  open,
}: {
  chat: ChatReport;
  report: Report;
  open: () => void;
}) {
  const shared = report.dual ? chat.shared : undefined;
  const daily=report.config?.chats.find(c=>c.id===chat.id)?.dailyWindow;
  const pending = !!report.reviews?.[chat.id] || (needsReview(report) && report.pending === chat.id);
  function openReview() {
    const panel = document.getElementById("review-"+chat.id);
    panel?.focus({preventScroll:true});
    panel?.scrollIntoView({block:"center"});
  }
  return (
    <div className={styles.chat}>
      <Button variant="plain" className={styles.chatName} onClick={pending ? openReview : open}>
        {chat.name}
        {daily && <small>{windowLabel(daily)} · {dailyLabel(daily)}</small>}
        <small>
          {pending ? "Открыть сверку" : "История · " + chat.entries.length}{" "}
          <Icon name="arrow-right" size={13} />
        </small>
      </Button>
      <div>
        <small>После нашего поста</small>
        <b>{shared == null ? "—" : shared + "/10"}</b>
      </div>
      {active(report).map((id) => (
        <div key={id}>
          <small>Рассылка {id}</small>
          {targetIds(report, id).includes(chat.id)
            ? progress(
                checkFor(report, chat, id),
                shared,
                id === 1 || !!report.dual,
              )
            : "Не участвует"}
        </div>
      ))}
    </div>
  );
}
