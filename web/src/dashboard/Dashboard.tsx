import { useState } from "react";
import { Banner, Badge, Button, Card, Countdown, DataTable, EmptyState, Input, Legend, Pagination, Select, StatCard, StatusPill, type BadgeVariant, type Column } from "../ui/index.ts";
import { useNow } from "../lib/hooks.ts";
import { stamp } from "../lib/format.ts";
import { deriveControl } from "./control.ts";
import { useControl, useReport } from "./hooks.ts";
import { buildRecords, journalPageSize, searchJournal, slicePage, sourceLabel, type JournalRecord } from "./journal.ts";
import { scheduleView, stats, summaryRows, type SummaryRow } from "./summary.ts";
import styles from "./Dashboard.module.css";

const legend:{variant:BadgeVariant;label:string}[] = [
  {variant:"sent",label:"✓ Отправлено"},
  {variant:"queued",label:"→ Следующий чат"},
  {variant:"waiting",label:"Ожидает сообщений"},
  {variant:"review",label:"Нужна проверка"},
  {variant:"idle",label:"Сегодня без отправок"}
];

const journalColumns:Column<JournalRecord>[] = [
  {key:"name",header:"Чат",render:record=>record.name},
  {key:"at",header:"Дата и время · Новосибирск",render:record=>stamp(record.at),nowrap:true},
  {key:"source",header:"Источник",render:record=>sourceLabel(record.source),nowrap:true},
  {key:"threshold",header:"Порог",render:record=>record.threshold}
];

const summaryColumns:Column<SummaryRow>[] = [
  {key:"name",header:"Чат",render:row=><><span className={styles.name}>{row.name}</span>
    {row.next&&<Badge variant="queued" className={styles.nextBadge}>{row.next}</Badge>}</>},
  {key:"sent",header:"Сегодня",render:row=><Badge variant={row.sent?"sent":"idle"}>
    {row.sent?"✓ Отправлено · "+row.sent:"Не отправлено"}</Badge>},
  {key:"lastAt",header:"Последняя отправка",render:row=><span className={styles.lastSent}>{stamp(row.lastAt)}</span>,nowrap:true},
  {key:"total",header:"Всего",render:row=>row.total},
  {key:"status",header:"Последняя проверка",render:row=><span className={styles.check}>
    <Badge variant={row.variant}>{row.status}</Badge>
    {row.detail&&<small className={styles.detail}>{row.detail}</small>}
  </span>,nowrap:true},
  {key:"checkedAt",header:"Проверено · Новосибирск",render:row=>stamp(row.checkedAt)}
];

export function Dashboard() {
  const feed=useReport();
  const now=useNow();
  const {report}=feed;
  // The control panel may act only on a report that is known to be current.
  const live=report&&!feed.lost&&feed.online?report:null;
  const control=useControl(live);
  const view=deriveControl(live,control.requested,now);
  const button=view.button;
  const [query,setQuery]=useState("");
  const [chatId,setChatId]=useState("");
  const [page,setPage]=useState(1);

  const records=report?buildRecords(report):[];
  const latest=records.find(record=>record.source==="confirmed");
  const totals=report?stats(report,now):null;
  const plan=report?scheduleView(report,now):null;
  const summary=report?summaryRows(report,now):[];
  const selected=report?.chats.some(chat=>chat.id===chatId)?chatId:"";
  const matches=searchJournal(records,selected,query);
  const journal=slicePage(matches,page);

  const connection=feed.connected
    ? feed.lost?["warn","Связь потеряна · переподключение"]
      : !feed.online?["warn","Ожидание Docker"]
      : !report?["warn","Нет истории"]
      : ["ok","Обновлено "+stamp(feed.lastRead)]
    : ["","Подключение…"];

  return <main className={styles.main}>
    <header className={styles.header}>
      <strong>max26 / MAX · Y</strong>
      <span className={[styles.connection,connection[0]&&styles[connection[0]]].filter(Boolean).join(" ")} role="status">{connection[1]}</span>
    </header>
    <h1 className={styles.title}>История публикаций</h1>
    {latest&&report&&<Banner tone="success" className={styles.latest} icon="✓" label="Последняя отправка"
      title={<a href={"#chat-"+report.chats.findIndex(chat=>chat.id===latest.id)}>{latest.name}</a>}
      trailing={<time>{stamp(latest.at)} · Новосибирск</time>}/>}
    <div className={styles.stats}>
      <StatCard tone="inverse" label="Отправлено сегодня" value={totals?.sentToday??"—"}/>
      <StatCard tone="inverse" label="Чатов сегодня" value={totals?.chatsToday??"—"}/>
      <StatCard tone="inverse" label="Всего в журнале" value={totals?.total??"—"}/>
      <StatCard tone="inverse" className={styles.lastStat} label="Планировщик" value={totals?.scheduler??"—"}/>
    </div>
    <div className={styles.control}>
      <StatusPill tone={view.tone}>{view.text}</StatusPill>
      {button&&<Button size="md" variant={button.action==="pause"?"primary":"success"} className={styles.controlButton}
        icon={<span aria-hidden="true">{button.icon}</span>} loading={button.loading}
        onClick={()=>control.run(button.action)}>{button.label}</Button>}
      {view.hint&&<span className={styles.hint}>{view.hint}</span>}
      {control.error&&<span className={styles.error} role="alert">{control.error}</span>}
    </div>
    <p className={styles.note}>Новосибирск · UTC+7{plan?.stop??""}</p>
    <div className={styles.schedule}>
      <StatCard tone="brand" label="Следующий чат в очереди" value={plan?.nextCheck??"—"}
        note={plan?.nextChat&&<a href={"#chat-"+(report?.cursor??0)}>{plan.nextChat}</a>}/>
      <StatCard tone="violet" label="Следующий проход" value={plan?.nextPass??"—"} note={plan?.passNote||undefined}/>
      <StatCard label="До следующего шага" value={<Countdown deadline={plan?.deadline??null} frozen={plan?.frozen} now={now} zero="Проверка чата"/>}
        note={plan?.progress||undefined}/>
    </div>
    <Card className={styles.section} title="По чатам" actions={<a href="#log">Все отправки ↓</a>}>
      <Legend items={legend}/>
      <DataTable columns={summaryColumns} rows={summary}
        row={row=>({id:row.anchor,className:row.next?styles.nextRow:styles.stripe})}/>
    </Card>
    <Card id="log" className={styles.section} title="Журнал отправок" actions={
      <div className={styles.tools} role="search">
        <Input type="search" className={styles.search} placeholder="Чат, дата, время или статус" aria-label="Поиск в журнале"
          autoComplete="off" value={query} onChange={event=>{setQuery(event.target.value);setPage(1);}}/>
        <Select className={styles.filter} aria-label="Фильтр по чату" value={selected}
          options={[{value:"",label:"Все чаты"},...(report?.chats.map(chat=>({value:chat.id,label:chat.name}))??[])]}
          onChange={value=>{setChatId(value);setPage(1);}}/>
        <Button onClick={()=>{setQuery("");setChatId("");setPage(1);}}>Сбросить</Button>
      </div>}>
      <DataTable columns={journalColumns} rows={journal.rows}/>
      {journal.rows.length===0&&<EmptyState>По заданным условиям отправок нет.</EmptyState>}
      <Pagination ariaLabel="Страницы журнала" page={journal.page} pageSize={journalPageSize} total={matches.length} onChange={setPage}/>
      <p className={styles.footnote}>Из старого состояния восстановлена только последняя запись каждого чата. Её время вычислено по ключу сообщения. Новые подтверждения сохраняются по отдельности.</p>
    </Card>
  </main>;
}
