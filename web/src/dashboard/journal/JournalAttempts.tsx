import { Disclosure } from "../../ui/index.ts";
import { stamp } from "../../lib/format.ts";
import { dayOf } from "../../lib/calendar.ts";
import styles from "../Dashboard.module.css";
import { kindLabels } from "../../../../scripts/autopost/autopost-model.ts";
import type { PageProps } from "../Dashboard.tsx";
import { reasons } from "../chats/ChatRow.tsx";

export function JournalAttempts({report,route}:PageProps) {
  const {campaign,chatId,date}=route;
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
  return <>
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
              : " · Позиция " + (item.slot + 1) + (item.cycleSize?" из "+item.cycleSize:"")}
          </b>
          <span>
            {
              {
                confirmed: "Опубликовано",
                failed: "Ошибка",
                pending: "Начата сверка",
                skipped: item.retryAt ? "Ожидаем новое объявление" : "Пропущено",
              }[item.result]
            }
          </span>
          {item.reason && <span>{item.reason}</span>}
          {item.plannedKind && item.plannedKind!==item.kind && <span>
            По плану · {kindLabels[item.plannedKind]} · Замена · {kindLabels[item.kind]}
          </span>}
          {item.checks?.map((check,i)=><small key={i}>{check}</small>)}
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
  </>;
}
