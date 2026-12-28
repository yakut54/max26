import { Button, DateTimePicker, Pagination, Select } from "../../ui/index.ts";
import { dayOf } from "../../lib/calendar.ts";
import { buildRecords, journalPageSize, slicePage } from "./journal.ts";
import styles from "../Dashboard.module.css";
import { EventLog } from "./EventLog.tsx";
import { pageUrl } from "../navigation.ts";
import type { PageProps } from "../Dashboard.tsx";
import { JournalAttempts } from "./JournalAttempts.tsx";
import { JournalEntry } from "./JournalEntry.tsx";

export function JournalPage(props:PageProps) {
  const {report,campaigns,showAuto,navigate,filterJournal,route,online}=props;
  const {chatId,campaign,date,number,events}=route;
  const records = report ? buildRecords(report) : [];
  const matches = records.filter(
    (record) =>
      (!chatId || record.id === chatId) &&
      (!campaign ||
        (record.auto ? "auto" : String(record.campaign ?? 1)) === campaign) &&
      (date === undefined ||
        (record.at != null && dayOf(record.at) === dayOf(date))),
  );
  const journal = slicePage(matches, number);
  return <>
    <div className={styles.tools}>
      <Button variant={events?"secondary":"primary"} aria-pressed={!events} onClick={()=>navigate(pageUrl("Журнал"))}>Публикации</Button>
      <Button variant={events?"primary":"secondary"} aria-pressed={events} onClick={()=>navigate("#journal/events")}>События</Button>
    </div>
  {events && <EventLog report={report} online={online} />}
  {!events && (
    <>
      <div className={styles.tools}>
        <Select
          aria-label="Чат"
          value={chatId}
          onChange={chatId=>filterJournal({chatId})}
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
          onChange={campaign=>filterJournal({campaign})}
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
          onChange={date=>filterJournal({date})}
        />
        <Button onClick={() => navigate(pageUrl("Журнал"),true)}>Сбросить</Button>
      </div>
        <JournalAttempts {...props}/>
      <section className={styles.list} aria-label="История публикаций">
          {journal.rows.map((record,index)=><JournalEntry key={record.auto?"auto-"+record.auto.id:record.ref??journal.start+index}
            record={record} report={report}/>)}
        {!matches.length && <p>По выбранным условиям отправок нет.</p>}
      </section>
      <Pagination
        page={journal.page}
        total={matches.length}
        pageSize={journalPageSize}
        onChange={number=>filterJournal({number})}
      />
    </>
  )}
  </>;
}
