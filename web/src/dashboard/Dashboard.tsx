import { useState } from "react";
import {
  Badge,
  Banner,
  Button,
  Countdown,
  DateTimePicker,
  Disclosure,
  Heading,
  PreviewImage,
  Icon,
  Input,
  Link,
  Pagination,
  Select,
  StatusPill,
} from "../ui/index.ts";
import { useNow } from "../lib/hooks.ts";
import { clock, dayStamp, stamp } from "../lib/format.ts";
import { dayOf } from "../lib/calendar.ts";
import { failureNotice, isActive, needsReview } from "./control.ts";
import { PublicationCard, PublicationControl } from "./PublicationCard.tsx";
import { useControl, useMailingControl, useReport } from "./hooks.ts";
import {
  buildRecords,
  journalPageSize,
  normalize,
  slicePage,
  sourceLabel,
} from "./journal.ts";
import type { Check, ChatReport, Report } from "./report.ts";
import styles from "./Dashboard.module.css";

import { Mailings, ChatSettings } from "./Admin.tsx";
import { AutopostCard, AutopostPanel } from "./Autopost.tsx";
import { EventLog } from "./EventLog.tsx";
import { kindLabels } from "../../../scripts/autopost-model.ts";
import {
  crossesMidnight,
  destinations,
  minutesLabel,
  permitted,
  scheduleState,
  windowLabel,
} from "../../../scripts/admin-model.ts";

const pages = ["Обзор", "Рассылки", "Автопостинг", "Чаты", "Журнал"] as const;
type Page = (typeof pages)[number];
function active(report?: Report | null) {
  return (
    report?.config?.campaigns
      .filter((c) => c.status === "active")
      .map((c) => c.id) ?? [1, 2]
  );
}
function targetIds(report: Report, id: number) {
  const item = report.config?.campaigns.find((c) => c.id === id);
  return item && report.config
    ? destinations(report.config, item)
    : report.chats.map((c) => c.id);
}
function checkFor(report: Report, chat: ChatReport, id: number) {
  return (
    report.queues?.[id]?.checks[chat.id] ??
    (id === 1 ? chat.check : id === 2 ? chat.second : undefined)
  );
}
const labels: Record<number, string> = {
  1: "Объявления",
  2: "Реклама и тарифы",
};

function CampaignCard({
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
  const sent = buildRecords(report).filter(
    (record) =>
      !record.auto &&
      (record.campaign ?? 1) === id &&
      record.at &&
      dayStamp(record.at) === dayStamp(now),
  );
  const version = item?.version ?? report.dual?.versions[id];
  const cursor = queue?.cursor ?? 0;
  const paused = !!data?.pause || !!queue?.pausedAt;
  const frozenAt = report.dual?.pausedAt;
  const end = report.run?.end ?? 0;
  // The schedule of the campaign: its lifetime and its daily sending time.
  const schedule = item
    ? scheduleState(item, now)
    : { open: true as const, reason: undefined, next: undefined };
  const open = schedule.open;
  // When the closed sending time opens again: today, tomorrow or a dated moment.
  const opensAt =
    schedule.next === undefined
      ? ""
      : dayStamp(schedule.next) === dayStamp(now)
        ? "Сегодня в " + clock(schedule.next)
        : dayStamp(schedule.next) === dayStamp(now + 86400000)
          ? "Завтра в " + clock(schedule.next)
          : stamp(schedule.next);
  const showTimer =
    running &&
    online &&
    !!targets.length &&
    !sending &&
    !needsReview(report) &&
    schedule.reason !== "expired";
  const waiting = nextAt > (frozenAt ?? now);
  const timerLabel = paused
    ? "Отправка приостановлена"
    : locked
      ? "Общая пауза"
      : schedule.reason === "not_started"
        ? "Старт"
        : schedule.reason === "outside_window"
          ? "Начало отправок"
          : waiting
            ? "До возможной отправки"
            : "Следующая проверка";
  const timerValue = paused ? (
    "После возобновления"
  ) : locked && !frozenAt ? (
    "Останавливается…"
  ) : schedule.next !== undefined &&
    (schedule.reason === "not_started" ||
      schedule.reason === "outside_window") ? (
    schedule.reason === "not_started" ? (
      stamp(schedule.next)
    ) : (
      opensAt
    )
  ) : nextAt >= end ? (
    "В следующий рабочий день"
  ) : waiting ? (
    <Countdown
      deadline={nextAt}
      now={now}
      zero="Сейчас"
      frozen={frozenAt === undefined ? null : Math.max(0, nextAt - frozenAt)}
    />
  ) : locked ? (
    "После возобновления"
  ) : current ? (
    "Проверяем чат"
  ) : (
    "В очереди"
  );
  const status = !enabled
    ? "Подготовлена"
    : sending
      ? "Отправляем…"
      : locked && !data?.pause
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
                          ? "Следующая в очереди"
                          : view.text;
  return (
    <PublicationCard
      title={"Рассылка " + id}
      subtitle={
        item
          ? item.name +
            " · " +
            minutesLabel(item) +
            " · " +
            windowLabel(item) +
            (crossesMidnight(item) ? " · след. день" : "")
          : labels[id]
      }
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
        { label: "Отправлено сегодня", value: sent.length },
        {
          label: "Чатов сегодня",
          value:
            new Set(sent.map((record) => record.id)).size +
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
      timer={
        showTimer
          ? {
              label: timerLabel,
              value: (
                <span
                  role="timer"
                  aria-label={"Рассылка " + id + " · " + timerLabel}
                >
                  {timerValue}
                </span>
              ),
              note:
                waiting && !locked && nextAt < end
                  ? (paused ? "При возобновлении — не раньше " : "Не раньше ") +
                    clock(nextAt)
                  : !open && !paused && !locked && schedule.next !== undefined
                    ? "Отправки " +
                      windowLabel(item!) +
                      (crossesMidnight(item!) ? " следующего дня" : "") +
                      " по Новосибирску"
                    : undefined,
            }
          : undefined
      }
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
    />
  );
}

const reasons: Record<string, string> = {
  material_unavailable: "Баннер недоступен",
  daily_limit: "Не чаще раза в сутки",
  daily_window: "Вне времени отправки в чат",
  wrong_chat: "Проверьте адрес чата",
  access_unknown: "Не удалось проверить доступ",
  incomplete: "История неполная",
  feed_changed: "Лента изменилась. Отправка пропущена",
  newer_publication: "Нужна сверка",
  draft: "Есть черновик",
  pinned_links: "Ограничение ссылок",
  editor: "Редактор недоступен",
  previous: "Найдена публикация",
  confirmed: "Отправлено",
  ready: "Готово",
  threshold: "Ожидание",
  shared: "Ожидание",
};
const review = (check?: Check) =>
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
  const remaining = count == null ? 0 : Math.max(25 - count, 10 - common, 0);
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

function ChatRow({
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
  const pending = needsReview(report) && report.pending === chat.id;
  return (
    <div className={styles.chat}>
      <Button variant="plain" className={styles.chatName} onClick={open}>
        {chat.name}
        {daily && <small>{windowLabel(daily)} · Один пост за 24 часа</small>}
        <small>
          {pending ? "Нужна сверка" : "История · " + chat.entries.length}{" "}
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

export function Dashboard() {
  const feed = useReport();
  const now = useNow();
  const { report } = feed;
  const campaigns = active(report);
  const unavailable =
    report?.config?.chats.filter(
      (c) => !c.archived && !c.disabled && !permitted(c),
    ).length ?? 0;
  const [manage, setManage] = useState(false);
  const online = feed.online && !feed.lost;
  const globalControl = useControl(
    report && online
      ? {
          ...report,
          pause: report.pauseAll,
          pausedAt: report.dual?.pausedAt,
        }
      : null,
    "all",
  );
  const locked = !!(
    globalControl.requested ||
    report?.pauseAll ||
    report?.dual?.pausedAt != null
  );
  const stopping = !!(
    report?.pauseAll &&
    report.dual?.pausedAt == null &&
    report.run?.status === "running"
  );
  const globalAction = report?.pauseAll ? "resume" : "pause";
  const [page, setPage] = useState<Page>("Обзор");
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState("");
  const [chatId, setChatId] = useState("");
  const [campaign, setCampaign] = useState("");
  const [date, setDate] = useState<number>();
  const [number, setNumber] = useState(1);
  const [events, setEvents] = useState(false);
  const navigate = (target: Page, id = "") => {
    setPage(target);
    setEvents(false);
    setChatId(id);
    setQuery("");
    setFilter("");
    setCampaign("");
    setDate(undefined);
    setNumber(1);
    window.scrollTo(0, 0);
  };
  const records = report ? buildRecords(report) : [];
  const latest = records.find(
    (record) =>
      record.source === "confirmed" &&
      (!record.auto || record.auto.state === "confirmed"),
  );
  const openAutoJournal = () => {
    navigate("Журнал");
    setCampaign("auto");
  };
  const showAuto = !!report?.config?.autopost && !!report.auto;
  const attempts =
    (!campaign || campaign === "auto") &&
    (!chatId || chatId === report?.config?.autopost?.target.id)
      ? (report?.auto?.attempts ?? []).filter(
          (item) => date === undefined || dayOf(item.at) === dayOf(date),
        )
      : [];
  const visits = (report?.visits ?? [])
    .filter(
      (item) =>
        (!campaign || String(item.campaign) === campaign) &&
        (!chatId || item.chatId === chatId) &&
        (date === undefined || dayOf(item.at) === dayOf(date)),
    )
    .reverse();
  const matches = records.filter(
    (record) =>
      (!chatId || record.id === chatId) &&
      (!campaign ||
        (record.auto ? "auto" : String(record.campaign ?? 1)) === campaign) &&
      (date === undefined ||
        (record.at != null && dayOf(record.at) === dayOf(date))),
  );
  const journal = slicePage(matches, number);
  const chats =
    report?.chats.filter((chat) => {
      if (report.config?.chats.find((c) => c.id === chat.id)?.archived)
        return false;
      const checks = campaigns
        .filter((id) => targetIds(report, id).includes(chat.id))
        .map((id) => checkFor(report, chat, id));
      if (!normalize(chat.name).includes(normalize(query))) return false;
      if (filter === "review")
        return (
          (needsReview(report) && chat.id === report.pending) ||
          checks.some(review)
        );
      if (filter === "ready")
        return (
          checks.some((check) => check?.reason === "ready") &&
          (chat.shared ?? 10) >= 10
        );
      return true;
    }) ?? [];
  return (
    <main className={styles.main}>
      <header className={styles.header}>
        <strong>
          max26 <span>MAX · Y</span>
        </strong>
        <nav aria-label="Разделы">
          {pages.map((name) => (
            <Button
              variant="plain"
              key={name}
              aria-current={page === name ? "page" : undefined}
              onClick={() => navigate(name)}
            >
              {name}
            </Button>
          ))}
        </nav>
        <StatusPill tone={online ? "success" : "warning"}>
          {online
            ? "На связи"
            : feed.lost
              ? "Переподключение"
              : "Ожидание Docker"}
        </StatusPill>
      </header>
      <div className={styles.title}>
        <Heading level={1}>{page}</Heading>
        <small>Новосибирск · UTC+7</small>
      </div>
      {!report ? (
        <p>Ожидаем данные планировщика…</p>
      ) : (
        <>
          {needsReview(report) && (
            <Button
              variant="plain"
              className={styles.alert}
              onClick={() => navigate("Журнал", report.pending)}
            >
              Нужна сверка ·{" "}
              {report.chats.find((chat) => chat.id === report.pending)?.name} ·
              Открыть журнал
            </Button>
          )}
          {page === "Обзор" && (
            <>
              {online && report.workerFailure && !needsReview(report) && (
                <Banner tone="warning">{failureNotice(report)}</Banner>
              )}
              {unavailable > 0 && (
                <Button
                  variant="plain"
                  className={styles.alert}
                  onClick={() => {
                    setManage(true);
                    navigate("Чаты");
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
                  <AutopostCard report={report} online={online} now={now} />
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
              <div className={styles.strip}>
                <span>
                  Время отправок{" "}
                  <b>
                    {[
                      ...new Set(
                        campaigns.map((id) => {
                          const it = report.config?.campaigns.find(
                            (c) => c.id === id,
                          );
                          return it ? windowLabel(it) : "06:00–23:00";
                        }),
                      ),
                    ].join(" · ")}
                  </b>
                </span>
                <span>Для отправки нужны 25 и 10 чужих сообщений</span>
              </div>
              {latest && (
                <Button
                  variant="plain"
                  className={styles.last}
                  onClick={() =>
                    latest.auto
                      ? openAutoJournal()
                      : navigate("Журнал", latest.id)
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
          )}
          {page === "Рассылки" &&
            (report.config ? (
              <Mailings
                report={report}
                online={online}
                now={now}
                locked={locked}
              />
            ) : (
              <p>Пока нет связи с каталогом рассылок.</p>
            ))}
          {page === "Автопостинг" &&
            (showAuto ? (
              <AutopostPanel report={report} online={online} now={now} />
            ) : (
              <p>Автопостинг недоступен для этого аккаунта.</p>
            ))}
          {page === "Чаты" && report.config && (
            <div className={styles.tools}>
              <Button
                variant={!manage ? "primary" : "secondary"}
                onClick={() => setManage(false)}
              >
                Мониторинг
              </Button>
              <Button
                variant={manage ? "primary" : "secondary"}
                onClick={() => setManage(true)}
              >
                Управление чатами
              </Button>
            </div>
          )}
          {page === "Чаты" && manage && report.config && (
            <ChatSettings config={report.config} />
          )}
          {page === "Чаты" && !manage && (
            <>
              <div className={styles.tools}>
                <Input
                  type="search"
                  aria-label="Найти чат"
                  placeholder="Найти чат"
                  value={query}
                  onChange={setQuery}
                  clearable
                />
                <Select
                  aria-label="Состояние"
                  value={filter}
                  onChange={setFilter}
                  options={[
                    { value: "", label: "Все чаты" },
                    ...(showAuto
                      ? [
                          {
                            value: report.config!.autopost!.target.id,
                            label: report.config!.autopost!.target.name,
                          },
                        ]
                      : []),
                    { value: "ready", label: "Готовы к отправке" },
                    { value: "review", label: "Нужна проверка" },
                  ]}
                />
              </div>
              <section
                className={styles.list}
                aria-label="Чаты"
                style={{ "--count": campaigns.length } as React.CSSProperties}
              >
                <div className={styles.columns}>
                  <b>Чат</b>
                  <b>После нашего поста</b>
                  {campaigns.map((id) => (
                    <b key={id}>Рассылка {id}</b>
                  ))}
                </div>
                {chats.map((chat) => (
                  <ChatRow
                    key={chat.id}
                    chat={chat}
                    report={report}
                    open={() => navigate("Журнал", chat.id)}
                  />
                ))}
                {!chats.length && <p>Чатов с такими условиями нет.</p>}
              </section>
            </>
          )}
          {page === "Журнал" && (
            <div className={styles.tools}>
              <Button variant={events?"secondary":"primary"} aria-pressed={!events} onClick={()=>setEvents(false)}>Публикации</Button>
              <Button variant={events?"primary":"secondary"} aria-pressed={events} onClick={()=>setEvents(true)}>События</Button>
            </div>
          )}
          {page === "Журнал" && events && <EventLog report={report} online={online} />}
          {page === "Журнал" && !events && (
            <>
              <div className={styles.tools}>
                <Select
                  aria-label="Чат"
                  value={chatId}
                  onChange={(value) => {
                    setChatId(value);
                    setNumber(1);
                  }}
                  options={[
                    { value: "", label: "Все чаты" },
                    ...report.chats.map((chat) => ({
                      value: chat.id,
                      label: chat.name,
                    })),
                  ]}
                />
                <Select
                  aria-label="Тип публикации"
                  value={campaign}
                  onChange={(value) => {
                    setCampaign(value);
                    setNumber(1);
                  }}
                  options={[
                    { value: "", label: "Все публикации" },
                    ...(showAuto
                      ? [{ value: "auto", label: "Автопостинг" }]
                      : []),
                    ...Array.from(
                      new Set([
                        ...(report.config?.campaigns.map((c) => c.id) ??
                          campaigns),
                        ...records
                          .filter((r) => !r.auto)
                          .map((r) => r.campaign ?? 1),
                      ]),
                    ).map((id) => ({
                      value: String(id),
                      label: "Рассылка " + id,
                    })),
                  ]}
                />
                <DateTimePicker
                  kind="date"
                  placeholder="Все даты"
                  aria-label="Дата отправки"
                  value={date}
                  onChange={(value) => {
                    setDate(value);
                    setNumber(1);
                  }}
                />
                <Button onClick={() => navigate("Журнал")}>Сбросить</Button>
              </div>
              {visits.length > 0 && (
                <Disclosure
                  className={styles.attempts}
                  title={"Повторные проверки чатов · " + visits.length}
                >
                  {visits.map((item, index) => (
                    <div className={styles.attempt} key={item.at + "-" + index}>
                      <b>
                        {stamp(item.at)} · Рассылка {item.campaign}
                      </b>
                      <span>
                        {report.chats.find((chat) => chat.id === item.chatId)
                          ?.name ?? item.chatId}
                      </span>
                      <small>
                        {item.reason === "feed_changed"
                          ? "Изменилось последнее сообщение"
                          : item.reason === "incomplete"
                            ? "MAX показал неполный список сообщений"
                            : item.reason === "ready"
                              ? "Проверка пройдена"
                              : (reasons[item.reason] ?? "Проверка завершена")}
                        {item.retry
                          ? " · Повторная проверка через 2 секунды"
                          : item.reason === "ready"
                            ? ""
                            : " · Отправка пропущена"}
                      </small>
                    </div>
                  ))}
                </Disclosure>
              )}
              {attempts.length > 0 && (
                <Disclosure
                  className={styles.attempts}
                  title={"Попытки автопостинга · " + attempts.length}
                >
                  {attempts.map((item, index) => (
                    <div key={item.at + "-" + index} className={styles.attempt}>
                      <b>
                        {stamp(item.at)} · {kindLabels[item.kind]}
                        {item.slot === null
                          ? ""
                          : " · Позиция " + (item.slot + 1)}
                      </b>
                      <span>
                        {
                          {
                            confirmed: "Опубликовано",
                            failed: "Ошибка",
                            pending: "Нужна сверка",
                            skipped: "Пропущено",
                          }[item.result]
                        }
                      </span>
                      {item.reason && <span>{item.reason}</span>}
                      {item.retryAt && (
                        <small>
                          Повтор запланирован на {stamp(item.retryAt)} ·
                          Новосибирск
                        </small>
                      )}
                    </div>
                  ))}
                </Disclosure>
              )}
              <section className={styles.list} aria-label="История публикаций">
                {journal.rows.map((record, index) => {
                  if (record.auto) {
                    const entry = record.auto;
                    const original =
                      entry.kind === "listing"
                        ? entry.sourceUrl
                        : entry.kind === "image"
                          ? undefined
                          : entry.source;
                    return (
                      <Disclosure
                        key={"auto-" + entry.id}
                        className={styles.entry}
                        title={
                          <>
                            <b>{record.name}</b>
                            <span>{kindLabels[entry.kind]}</span>
                            <span>{stamp(entry.at)}</span>
                            <Badge
                              variant={
                                entry.state === "confirmed"
                                  ? "success"
                                  : "warning"
                              }
                            >
                              {entry.state === "pending"
                                ? "Нужна сверка"
                                : entry.state === "cancelled"
                                  ? "Отменено"
                                  : "Подтверждено"}
                            </Badge>
                            <span className={styles.postLinks}>
                              {original && (
                                <Link
                                  href={original}
                                  target="_blank"
                                  rel="noreferrer"
                                  onClick={(event) => event.stopPropagation()}
                                >
                                  Открыть оригинал
                                </Link>
                              )}
                              {entry.kind === "listing" && !original && (
                                <Link
                                  href={entry.source}
                                  target="_blank"
                                  rel="noreferrer"
                                  onClick={(event) => event.stopPropagation()}
                                >
                                  Исходный чат
                                </Link>
                              )}
                              <Link
                                href={
                                  entry.postUrl ??
                                  "https://web.max.ru" + record.id
                                }
                                target="_blank"
                                rel="noreferrer"
                                onClick={(event) => event.stopPropagation()}
                              >
                                {entry.postUrl
                                  ? "Открыть пост"
                                  : "Открыть канал"}
                              </Link>
                            </span>
                          </>
                        }
                      >
                        <div className={styles.material}>
                          <p>
                            План · {stamp(entry.plannedAt)} (Нск)
                            <br />
                            {entry.slot === null
                              ? entry.kind === "banner" ? "Ежедневный рекламный баннер" : "Утреннее приветствие"
                              : "Позиция " +
                                (entry.slot + 1) +
                                " из " +
                                (entry.cycleSize ?? 10)}
                            <br />
                            {entry.content}
                          </p>
                          {entry.kind === "image" && (
                            <span>{entry.source}</span>
                          )}
                        </div>
                      </Disclosure>
                    );
                  }
                  const material =
                    record.version && report.dual?.materials[record.version];
                  return (
                    <Disclosure
                      key={record.ref ?? journal.start + index}
                      className={styles.entry}
                      title={
                        <>
                          <b>{record.name}</b>
                          <span>Рассылка {record.campaign ?? 1}</span>
                          <span>{stamp(record.at)}</span>
                          <Badge variant="success">
                            {sourceLabel(record.source)}
                          </Badge>
                          {record.ref && (
                            <Link
                              className={styles.postLink}
                              href={record.postUrl ?? "/post/" + record.ref}
                              target="_blank"
                              rel="noreferrer"
                              onClick={(event) => event.stopPropagation()}
                            >
                              Открыть пост
                            </Link>
                          )}
                        </>
                      }
                    >
                      {material ? (
                        <div className={styles.material}>
                          {report.config &&
                          !report.config.campaigns.some(
                            (c) => c.version === record.version,
                          ) ? (
                            <small>Баннер удалён</small>
                          ) : (
                            <PreviewImage
                              src={"/banner/" + record.version}
                              alt="Баннер публикации"
                            />
                          )}
                          <p>{material.text}</p>
                        </div>
                      ) : (
                        <p>Для этой записи текст и баннер не сохранены.</p>
                      )}
                    </Disclosure>
                  );
                })}
                {!matches.length && <p>По выбранным условиям отправок нет.</p>}
              </section>
              <Pagination
                page={journal.page}
                total={matches.length}
                pageSize={journalPageSize}
                onChange={setNumber}
              />
            </>
          )}
        </>
      )}
    </main>
  );
}
