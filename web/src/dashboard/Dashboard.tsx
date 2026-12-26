import { useState } from "react";
import {
  Badge,
  Button,
  Countdown,
  Icon,
  Input,
  Pagination,
  Progress,
  Select,
  StatusPill,
  SummaryCard,
} from "../ui/index.ts";
import { useNow } from "../lib/hooks.ts";
import { clock, dayStamp, stamp } from "../lib/format.ts";
import { deriveControl, needsReview } from "./control.ts";
import { useControl, useReport } from "./hooks.ts";
import {
  buildRecords,
  journalPageSize,
  normalize,
  slicePage,
  sourceLabel,
} from "./journal.ts";
import type { Check, ChatReport, Report } from "./report.ts";
import styles from "./Dashboard.module.css";

const pages = ["Обзор", "Чаты", "Журнал"] as const;
type Page = (typeof pages)[number];
const campaigns = [1, 2] as const;
const labels = { 1: "Объявления", 2: "Реклама и тарифы" };

function CampaignCard({
  id,
  report,
  online,
  now,
  locked,
}: {
  id: 1 | 2;
  report: Report;
  online: boolean;
  now: number;
  locked: boolean;
}) {
  const second = id === 2;
  const enabled = !second || !!report.dual;
  const queue = second ? report.dual?.second : report;
  const data =
    enabled && online
      ? {
          ...report,
          pausedAt: queue?.pausedAt,
          pause: second ? report.pauseSecond : report.pause,
        }
      : null;
  const control = useControl(data, id);
  const view = deriveControl(data, control.requested, now);
  const button = view.button;
  const sending = online && report.pending && !needsReview(report) && (report.dual?.pending ?? 1) === id;
  const running =
    enabled &&
    report.run?.status === "running" &&
    report.run.end > now &&
    report.workerOnline !== false;
  const current =
    running && !locked &&
    !data?.pause &&
    !queue?.pausedAt &&
    (report.dual?.active ?? 1) === id;
  const sent = buildRecords(report).filter(
    (record) =>
      (record.campaign ?? 1) === id &&
      record.at &&
      dayStamp(record.at) === dayStamp(now),
  );
  const version = report.dual?.versions[id];
  const cursor = queue?.cursor ?? 0;
  const status = !enabled
    ? "Подготовлена"
    : sending
      ? "Отправляем…"
    : locked && !data?.pause
      ? report.dual?.pausedAt != null ? "На общей паузе" : "Останавливается…"
    : data?.pause && !queue?.pausedAt && running
      ? "Останавливается…"
      : data?.pause
        ? "На паузе"
        : current && online
          ? "Работает"
          : running && online && !queue?.pausedAt
            ? "Следующая в очереди"
            : view.text;
  return (
    <SummaryCard
      title={"Рассылка " + id}
      subtitle={labels[id]}
      image={{ src: "/banner/" + (version ?? id), alt: "Баннер рассылки " + id }}
      status={
        <>
          <StatusPill tone={!enabled || status === "Следующая в очереди" ? "neutral" :
            sending ? "info" : locked ? "warning" : view.tone}>{status}</StatusPill>
          {status === "Следующая в очереди" && report.dual && (
            <small>Начнёт автоматически после рассылки {report.dual.active}</small>
          )}
        </>
      }
      metrics={[
        { label: "Отправлено сегодня", value: sent.length },
        {
          label: "Чатов сегодня",
          value: new Set(sent.map((record) => record.id)).size + " из " +
            (report.totalChats ?? report.chats.length),
        },
      ]}
      detail={{
        label: sending ? "Отправляем в" : "Следующий чат",
        value: sending ? report.chats.find(chat => chat.id === report.pending)?.name :
          enabled ? report.chats[cursor]?.name : "—",
        note: !sending && current && online &&
          (report.nextAt > now ? "Проверка в " + clock(report.nextAt) : "Проверка чата"),
      }}
      actions={
        <>
          {button && enabled ? (
            <Button
              variant={button.action === "pause" ? "secondary" : "success"}
              icon={<Icon name={button.icon} />}
              loading={button.loading}
              disabled={locked || (button.action === "resume" && !!report.pending)}
              aria-label={button.label + " · Рассылка " + id}
              onClick={() => control.run(button.action)}
            >
              {button.label}
            </Button>
          ) : (
            !enabled && <Button disabled>Ожидает запуска</Button>
          )}
          {control.error && <p role="alert">{control.error}</p>}
        </>
      }
    >
      <Progress
        label={"Обход №" + (queue?.pass ?? 1)}
        value={cursor}
        max={report.chats.length}
        aria-label={"Проверено чатов в рассылке " + id}
      />
    </SummaryCard>
  );
}

const reasons: Record<string, string> = {
  incomplete: "История неполная",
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
    "incomplete",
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
  return (
    <div className={styles.cell}>
      {count != null && <b>{count}/25</b>}
      <Badge variant={review(check) ? "danger" : ready ? "success" : "neutral"}>
        {review(check)
          ? reasons[check.reason]
          : remaining
            ? "Осталось " + remaining
            : (reasons[check.reason] ?? "Нет проверки")}
      </Badge>
      {check.gap && <small>История неполная</small>}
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
  const pending = needsReview(report) && report.pending === chat.id;
  return (
    <div className={styles.chat}>
      <button className={styles.chatName} onClick={open}>
        {chat.name}
        <small>
          {pending ? "Нужна сверка" : "История · " + chat.entries.length}{" "}
          <Icon name="arrow-right" size={13} />
        </small>
      </button>
      <div>
        <small>После нашего поста</small>
        <b>{shared == null ? "—" : shared + "/10"}</b>
      </div>
      <div>
        <small>Рассылка 1</small>
        {progress(chat.check, shared, true)}
      </div>
      <div>
        <small>Рассылка 2</small>
        {progress(chat.second, shared, !!report.dual)}
      </div>
    </div>
  );
}

export function Dashboard() {
  const feed = useReport();
  const now = useNow();
  const { report } = feed;
  const online = feed.online && !feed.lost;
  const globalControl = useControl(report && online ? {...report, pause:report.pauseAll} : null, "all");
  const locked = !!(globalControl.requested || report?.pauseAll || report?.dual?.pausedAt != null);
  const stopping = !!(report?.pauseAll && report.dual?.pausedAt == null && report.run?.status === "running");
  const globalAction = report?.pauseAll ? "resume" : "pause";
  const [page, setPage] = useState<Page>("Обзор");
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState("");
  const [chatId, setChatId] = useState("");
  const [campaign, setCampaign] = useState("");
  const [date, setDate] = useState("");
  const [number, setNumber] = useState(1);
  const navigate = (target: Page, id = "") => {
    setPage(target);
    setChatId(id);
    setQuery("");
    setFilter("");
    setCampaign("");
    setDate("");
    setNumber(1);
    window.scrollTo(0, 0);
  };
  const records = report ? buildRecords(report) : [];
  const latest = records.find((record) => record.source === "confirmed");
  const matches = records.filter(
    (record) =>
      (!chatId || record.id === chatId) &&
      (!campaign || String(record.campaign ?? 1) === campaign) &&
      (!date ||
        (record.at &&
          dayStamp(record.at) ===
            dayStamp(Date.parse(date + "T12:00:00+07:00")))),
  );
  const journal = slicePage(matches, number);
  const chats =
    report?.chats.filter((chat) => {
      if (!normalize(chat.name).includes(normalize(query))) return false;
      if (filter === "review")
        return (
          (needsReview(report) && chat.id === report.pending) ||
          review(chat.check) ||
          review(chat.second)
        );
      if (filter === "ready")
        return (
          [chat.check, chat.second].some(
            (check) => check?.reason === "ready",
          ) && (chat.shared ?? 10) >= 10
        );
      return true;
    }) ?? [];
  const waiting =
    report?.run?.status === "running" &&
    report.nextAt > now &&
    report.nextAt < report.run.end &&
    online &&
    report.workerOnline !== false &&
    !locked && !report.pending && !(report.pause && (!report.dual || report.pauseSecond));
  return (
    <main className={styles.main}>
      <header className={styles.header}>
        <strong>
          max26 <span>MAX · Y</span>
        </strong>
        <nav aria-label="Разделы">
          {pages.map((name) => (
            <button
              key={name}
              aria-current={page === name ? "page" : undefined}
              onClick={() => navigate(name)}
            >
              {name}
            </button>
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
        <h1>{page}</h1>
        <small>Новосибирск · UTC+7</small>
      </div>
      {!report ? (
        <p>Ожидаем данные планировщика…</p>
      ) : (
        <>
          {needsReview(report) && (
            <button
              className={styles.alert}
              onClick={() => navigate("Журнал", report.pending)}
            >
              Нужна сверка ·{" "}
              {report.chats.find((chat) => chat.id === report.pending)?.name} ·
              Открыть журнал
            </button>
          )}
          {page === "Обзор" && (
            <>
              {report.dual && (
                <div className={styles.global}>
                  <span role="status">
                    {globalControl.error ?? (stopping || globalControl.requested === "pause"
                      ? "Останавливаем обе рассылки…"
                      : globalControl.requested === "resume" || (!report.pauseAll && locked)
                        ? "Возобновляем…"
                        : report.pauseAll ? "Общая пауза" : "")}
                  </span>
                  <Button
                    variant={report.pauseAll ? "success" : "primary"}
                    icon={<Icon name={report.pauseAll ? "play" : "pause"} />}
                    disabled={!online || stopping || needsReview(report) || report.run?.status === "stopped" ||
                      (!report.pauseAll && locked) || (report.pauseAll && !!report.pending)}
                    loading={!!globalControl.requested}
                    onClick={() => globalControl.run(globalAction)}
                  >
                    {report.pauseAll ? "Снять общую паузу" : "Приостановить обе"}
                  </Button>
                </div>
              )}
              <div className={styles.cards}>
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
                  Рабочее время <b>06:00–23:00</b>
                </span>
                {waiting && (
                  <span>
                    {report.dual?.waitReason === "empty"
                      ? "Пауза после пустого круга"
                      : "До следующей проверки"}{" "}
                    <b>
                      <Countdown
                        now={now}
                        deadline={report.nextAt}
                        zero="Сейчас"
                      />
                    </b>
                  </span>
                )}
              </div>
              {latest && (
                <button
                  className={styles.last}
                  onClick={() => navigate("Журнал", latest.id)}
                >
                  <small>
                    Последняя отправка · Рассылка {latest.campaign ?? 1}
                  </small>
                  <b>{latest.name}</b>
                  <span>{stamp(latest.at)}</span>
                </button>
              )}
            </>
          )}
          {page === "Чаты" && (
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
                    { value: "ready", label: "Готовы к отправке" },
                    { value: "review", label: "Нужна проверка" },
                  ]}
                />
              </div>
              <section className={styles.list} aria-label="Чаты">
                <div className={styles.columns}>
                  <b>Чат</b>
                  <b>После нашего поста</b>
                  <b>Рассылка 1</b>
                  <b>Рассылка 2</b>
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
                  aria-label="Рассылка"
                  value={campaign}
                  onChange={(value) => {
                    setCampaign(value);
                    setNumber(1);
                  }}
                  options={[
                    { value: "", label: "Обе рассылки" },
                    ...campaigns.map((id) => ({
                      value: String(id),
                      label: "Рассылка " + id,
                    })),
                  ]}
                />
                <input
                  type="date"
                  aria-label="Дата отправки"
                  value={date}
                  onChange={(event) => {
                    setDate(event.target.value);
                    setNumber(1);
                  }}
                />
                <Button onClick={() => navigate("Журнал")}>Сбросить</Button>
              </div>
              <section className={styles.list} aria-label="История публикаций">
                {journal.rows.map((record, index) => {
                  const material =
                    record.version && report.dual?.materials[record.version];
                  return (
                    <details
                      key={journal.start + index}
                      className={styles.entry}
                    >
                      <summary>
                        <b>{record.name}</b>
                        <span>Рассылка {record.campaign ?? 1}</span>
                        <span>{stamp(record.at)}</span>
                        <Badge variant="success">
                          {sourceLabel(record.source)}
                        </Badge>
                      </summary>
                      {material ? (
                        <div className={styles.material}>
                          <img
                            src={"/banner/" + record.version}
                            alt="Баннер публикации"
                          />
                          <p>{material.text}</p>
                        </div>
                      ) : (
                        <p>Для этой записи текст и баннер не сохранены.</p>
                      )}
                    </details>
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
