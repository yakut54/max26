import { Button, Heading, StatusPill } from "../ui/index.ts";
import { useNow } from "../lib/hooks.ts";
import { needsReview } from "./shared/control.ts";
import { useControl, useReport } from "./shared/hooks.ts";
import type { Report } from "./shared/report.ts";
import styles from "./Dashboard.module.css";
import { Mailings } from "./mailings/Mailings.tsx";
import { ChatSettings } from "./chats/ChatSettings.tsx";
import { AutopostPanel } from "./autopost/Autopost.tsx";
import { pageUrl, pages, useDashboardNavigation } from "./navigation.ts";
import { active } from "./shared/campaigns.ts";
import { Overview } from "./overview/Overview.tsx";
import { ChatMonitor } from "./chats/ChatMonitor.tsx";
import { JournalPage } from "./journal/JournalPage.tsx";

export type PageProps = ReturnType<typeof useDashboardNavigation> & {
  report:Report;
  online:boolean;
  now:number;
  campaigns:number[];
  showAuto:boolean;
};

export function Dashboard() {
  const feed = useReport();
  const now = useNow();
  const { report } = feed;
  const campaigns = active(report);
  const {route,navigate,filterJournal}=useDashboardNavigation();
  const {page,manage,archive}=route;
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
  const showAuto = !!report?.config?.autopost && !!report.auto;
  const props = {report,online,now,campaigns,showAuto,route,navigate,filterJournal};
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
              onClick={() => {
                navigate(pageUrl(name));
              }}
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
              onClick={() => navigate(pageUrl("Журнал",{chatId:report.pending}))}
            >
              Нужна сверка ·{" "}
              {report.chats.find((chat) => chat.id === report.pending)?.name} ·
              Открыть журнал
            </Button>
          )}
          {page === "Обзор" && <Overview {...props} report={report} locked={locked} globalControl={globalControl}/>}
          {page === "Рассылки" &&
            (report.config ? (
              <Mailings
                key={String(archive)}
                archive={archive}
                onArchiveChange={()=>navigate(archive?"#mailings":"#mailings/archive")}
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
                onClick={() => navigate(pageUrl("Чаты"))}
              >
                Мониторинг
              </Button>
              <Button
                variant={manage ? "primary" : "secondary"}
                onClick={() => navigate("#chats/manage")}
              >
                Управление чатами
              </Button>
            </div>
          )}
          {page === "Чаты" && manage && report.config && (
            <ChatSettings config={report.config} key={String(archive)} archive={archive}
              onArchiveChange={()=>navigate(archive?"#chats/manage":"#chats/archive")} />
          )}
          {page === "Чаты" && !manage && <ChatMonitor {...props} report={report}/>}
          {page === "Журнал" && <JournalPage {...props} report={report}/>}
        </>
      )}
    </main>
  );
}
