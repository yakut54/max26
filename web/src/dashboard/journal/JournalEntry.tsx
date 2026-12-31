import { Badge, Disclosure, PreviewImage, Link } from "../../ui/index.ts";
import { bannerVersions } from "../../../../scripts/admin/banners.ts";
import { stamp } from "../../lib/format.ts";
import { sourceLabel } from "./journal.ts";
import type { Report } from "../shared/report.ts";
import styles from "../Dashboard.module.css";
import { kindLabels, originalPostUrl } from "../../../../scripts/autopost/autopost-model.ts";
import type { JournalRecord } from "./journal.ts";

export function JournalEntry({record,report}:{record:JournalRecord; report:Report}) {
  if (record.auto) {
    const entry = record.auto;
    const original = originalPostUrl(entry);
    return (
      <Disclosure
        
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
              {entry.state === "unconfirmed" ? "Не подтверждено" : entry.state === "pending"
                ? "Сверяем в MAX"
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
            Публикация №{entry.id} · План · {stamp(entry.plannedAt)} (Нск)
            <br />
            {entry.slot === null
              ? kindLabels[entry.kind]
              : "Позиция " +
                (entry.slot + 1) +
                " из " +
                (entry.cycleSize ?? 10)}
            <br />
            {entry.plannedKind && <>По плану · {kindLabels[entry.plannedKind]}<br /></>}
            {entry.state==="confirmed"?"Отправлено":"Материал"} · {kindLabels[entry.kind]} · Вложений {entry.photoCount}
            <br />
            {entry.state==="unconfirmed" && <>MAX не подтвердил отправку. Планировщик исключил повтор и продолжил цикл.<br /></>}
            {entry.checks?.map((check,i)=><span key={i}>{check}<br /></span>)}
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
            (c) => bannerVersions(c).some(version => version === record.version),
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
}
