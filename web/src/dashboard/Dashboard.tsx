import { Avatar, Button, Heading, StatusPill } from "../ui/index.ts";
import { useNow } from "../lib/hooks.ts";
import { needsReview } from "./shared/control.ts";
import { useControl, useReport } from "./shared/hooks.ts";
import type { Report } from "./shared/report.ts";
import styles from "./Dashboard.module.css";
import { Mailings } from "./mailings/Mailings.tsx";
import { ChatSettings } from "./chats/ChatSettings.tsx";
import { AutopostPanel } from "./autopost/Autopost.tsx";
import { ChannelSetup } from "./autopost/ChannelSetup.tsx";
import { pageUrl, pages, useDashboardNavigation } from "./navigation.ts";
import { active } from "./shared/campaigns.ts";
import { Overview } from "./overview/Overview.tsx";
import { ChatMonitor } from "./chats/ChatMonitor.tsx";
import { JournalPage } from "./journal/JournalPage.tsx";
import { MailingReview } from "./mailings/MailingReview.tsx";
import { ProfilePanel } from "../auth/ProfilePanel.tsx";
import { useMaxConnection } from "../auth/MaxConnection.tsx";
import type { AuthUser } from "../auth/api.ts";

export type PageProps = ReturnType<typeof useDashboardNavigation> & {
  report:Report;
  online:boolean;
  now:number;
  campaigns:number[];
  showAuto:boolean;
};

export function Dashboard({ user, onUserChange, onLogout }: {
  user?: AuthUser;
  onUserChange?: (user: AuthUser) => void;
  onLogout?: () => void;
}) {
  const connection = useMaxConnection(user?.maxLink ?? null);
  const feed = useReport(connection.connected);
  const now = useNow();
  const { report } = feed;
  const campaigns = active(report);
  const {route,navigate,filterJournal}=useDashboardNavigation();
  const {manage,archive}=route;
  const page = connection.connected ? route.page : "Профиль";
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
        <div className={styles.brand}>
          <strong>max26</strong>
          {user && (
            <span className={styles.user} title={user.email}>
              <Avatar
                size="sm"
                name={user.login}
                src={user.avatarPath
                  ? "/api/profile/avatar?v=" + encodeURIComponent(user.avatarPath)
                  : null}
              />
              <span className={styles.userName}>{user.login}</span>
            </span>
          )}
        </div>
        <nav aria-label="Разделы">
          {pages.map((name) => (
            <Button
              disabled={!connection.connected && name !== "Профиль"}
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
        <div className={styles.account}>
          <StatusPill tone={online ? "success" : "warning"}>
            {online
              ? "На связи"
              : feed.lost
                ? "Переподключение"
                : connection.connected ? "Ожидание планировщика" : "Подключение MAX"}
          </StatusPill>
          {onLogout && <Button variant="ghost" size="sm" onClick={onLogout}>Выйти</Button>}
        </div>
      </header>
      <div className={styles.title}>
        <Heading level={1}>{page}</Heading>
        <small>Новосибирск · UTC+7</small>
      </div>
      {page === "Профиль" && user && onUserChange ? (
        <ProfilePanel user={user} onUserChange={onUserChange} connection={connection} />
      ) : !report ? (
        <p>Ожидаем данные планировщика…</p>
      ) : (
        <>
          {report.config && <MailingReview report={report} online={online}
            pending={needsReview(report)?report.pending:undefined}/>}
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
            ) : report.config?.account.startsWith("https://max.ru/u/") ? (
              <ChannelSetup config={report.config} online={online} />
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
          {page === "Профиль" && !user && <p>Профиль доступен после входа.</p>}
        </>
      )}
    </main>
  );
}
