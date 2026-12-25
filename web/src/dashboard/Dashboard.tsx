import { useState } from "react";
import { Banner, Badge, Button, Card, Countdown, DataTable, EmptyState, Heading, Icon, Input, Link, Legend, Pagination, Select, StatCard, StatusPill, Text, type BadgeVariant, type Column, type IconName, type StatusTone } from "../ui/index.ts";
import { useNow } from "../lib/hooks.ts";
import { stamp } from "../lib/format.ts";
import { deriveControl } from "./control.ts";
import { useControl, useReport } from "./hooks.ts";
import { buildRecords, journalPageSize, searchJournal, slicePage, sourceLabel, type JournalRecord } from "./journal.ts";
import { scheduleView, stats, summaryRows, type SummaryRow } from "./summary.ts";
import styles from "./Dashboard.module.css";

const legend:{variant:BadgeVariant;icon:IconName;label:string}[] = [
  {variant:"success",icon:"check",label:"Отправлено"},
  {variant:"info",icon:"arrow-right",label:"Следующий чат"},
  {variant:"warning",icon:"clock",label:"Ожидает сообщений"},
  {variant:"danger",icon:"alert",label:"Нужна проверка"},
  {variant:"neutral",icon:"minus",label:"Сегодня без отправок"}
];

const journalColumns:Column<JournalRecord>[] = [
  {key:"name",header:"Чат",width:"42%",render:record=>record.name},
  {key:"at",header:"Дата и время · Новосибирск",render:record=>stamp(record.at),nowrap:true},
  {key:"source",header:"Источник",render:record=>sourceLabel(record.source),nowrap:true},
  {key:"threshold",header:"Порог",width:"90px",render:record=>record.threshold}
];

const summaryColumns:Column<SummaryRow>[] = [
  {key:"name",header:"Чат",width:"28%",render:row=><span className={styles.stack}>
    {row.name}
    {row.next&&<Badge variant="info" size="sm" icon={<Icon name="arrow-right" size={12}/>}>{row.next}</Badge>}
  </span>},
  {key:"sent",header:"Сегодня",width:"15%",render:row=><Badge variant={row.sent?"success":"neutral"} icon={row.sent?<Icon name="check" size={13}/>:undefined}>
    {row.sent?"Отправлено · "+row.sent:"Не отправлено"}</Badge>},
  {key:"lastAt",header:"Последняя отправка",width:"16%",nowrap:true,render:row=><Text as="span" weight="semibold" tone="success">{stamp(row.lastAt)}</Text>},
  {key:"total",header:"Всего",width:"6%",render:row=>row.total},
  {key:"status",header:"Последняя проверка",width:"18%",render:row=><span className={styles.stack}>
    <Badge variant={row.variant}>{row.status}</Badge>
    {row.detail&&<span className={styles.detail}><Text as="span" size="sm" tone="warning">{row.detail}</Text></span>}
  </span>},
  {key:"checkedAt",header:"Проверено · Новосибирск",width:"17%",nowrap:true,render:row=>stamp(row.checkedAt)}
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
  const reset=()=>{ setQuery(""); setChatId(""); setPage(1); };

  const connection:{tone:StatusTone;text:string}=!feed.connected?{tone:"neutral",text:"Подключение…"}
    : feed.lost?{tone:"warning",text:"Связь потеряна · переподключение"}
    : !feed.online?{tone:"warning",text:"Ожидание Docker"}
    : !report?{tone:"neutral",text:"Нет истории"}
    : {tone:"success",text:"Обновлено "+stamp(feed.lastRead)};

  return <main className={styles.main}>
    <header className={styles.header}>
      <span className={styles.brand}>max26 <span>/ MAX · Y</span></span>
      <StatusPill tone={connection.tone}>{connection.text}</StatusPill>
    </header>
    <div className={styles.title}><Heading level={1}>История публикаций</Heading></div>
    {latest&&report&&<Banner tone="success" className={styles.latest} title="Последняя отправка"
      trailing={<time>{stamp(latest.at)} · Новосибирск</time>}>
      <Link variant="inherit" href={"#chat-"+report.chats.findIndex(chat=>chat.id===latest.id)}>{latest.name}</Link>
    </Banner>}
    <div className={styles.stats}>
      <StatCard tone="inverse" label="Отправлено сегодня" value={totals?.sentToday??"—"}/>
      <StatCard tone="inverse" label="Чатов сегодня" value={totals?.chatsToday??"—"}/>
      <StatCard tone="inverse" label="Всего в журнале" value={totals?.total??"—"}/>
      <StatCard tone="inverse" className={styles.lastStat} label="Планировщик" value={totals?.scheduler??"—"}/>
    </div>
    <div className={styles.control}>
      <StatusPill tone={view.tone}>{view.text}</StatusPill>
      {button&&<Button variant={button.action==="pause"?"primary":"success"} className={styles.controlButton}
        icon={<Icon name={button.icon}/>} loading={button.loading}
        onClick={()=>control.run(button.action)}>{button.label}</Button>}
      {view.hint&&<Text as="span" size="sm" tone="muted" className={styles.full}>{view.hint}</Text>}
      {control.error&&<Banner tone="danger" role="alert" className={styles.full} title="Команда не подтверждена">
        Проверьте состояние планировщика.
      </Banner>}
    </div>
    <div className={styles.note}><Text>Новосибирск · UTC+7{plan?.stop??""}</Text></div>
    <div className={styles.schedule}>
      <StatCard tone="brand" label="Следующий чат в очереди" value={plan?.nextCheck??"—"}
        note={plan?.nextChat&&<Link variant="inherit" href={"#chat-"+(report?.cursor??0)}>{plan.nextChat}</Link>}/>
      <StatCard tone="soft" label="Следующий проход" value={plan?.nextPass??"—"} note={plan?.passNote||undefined}/>
      <StatCard label="До следующего шага" value={live?.workerOnline===false?"Остановлен":<Countdown deadline={plan?.deadline??null} frozen={plan?.frozen} now={now} zero="Проверка чата"/>}
        note={plan?.progress||undefined}/>
    </div>
    <Card className={styles.section} title="По чатам" actions={<Link href="#log">Все отправки <Icon name="arrow-down" size={14}/></Link>}>
      <Legend items={legend}/>
      <DataTable columns={summaryColumns} rows={summary} layout="fixed" minWidth="1040px"
        row={row=>({id:row.anchor,stripe:!row.next,highlight:!!row.next})}/>
    </Card>
    <Card id="log" className={styles.section} title="Журнал отправок" actions={
      <div className={styles.tools} role="search">
        <Input type="search" className={styles.search} placeholder="Чат, дата, время или статус" aria-label="Поиск в журнале"
          autoComplete="off" clearable icon={<Icon name="search" size={16}/>} value={query}
          onChange={value=>{ setQuery(value); setPage(1); }}/>
        <Select className={styles.filter} aria-label="Фильтр по чату" value={selected}
          options={[{value:"",label:"Все чаты"},...(report?.chats.map(chat=>({value:chat.id,label:chat.name}))??[])]}
          onChange={value=>{ setChatId(value); setPage(1); }}/>
        <Button onClick={reset}>Сбросить</Button>
      </div>}>
      <DataTable columns={journalColumns} rows={journal.rows}/>
      {records.length===0
        ?<EmptyState icon="clock" title="Публикаций пока нет" description="Журнал заполнится после первой подтверждённой отправки."/>
        :matches.length===0&&<EmptyState title="По заданным условиям отправок нет."
          description="Измените запрос или выберите другой чат."
          action={<Button size="sm" onClick={reset}>Сбросить фильтры</Button>}/>}
      <Pagination ariaLabel="Страницы журнала" page={journal.page} pageSize={journalPageSize} total={matches.length} onChange={setPage}/>
      <div className={styles.footnote}>
        <Text size="sm" tone="muted">Из старого состояния восстановлена только последняя запись каждого чата. Её время вычислено по ключу сообщения. Новые подтверждения сохраняются по отдельности.</Text>
      </div>
    </Card>
  </main>;
}
