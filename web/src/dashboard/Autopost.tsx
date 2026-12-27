import { useState } from "react";
import { Banner, Button, Card, ConfirmDialog, Countdown, Disclosure, Heading, Link, Progress, Select, StatusPill, SummaryCard } from "../ui/index.ts";
import { autoTiming, dayStart, kindLabels, type Autopost, type Kind } from "../../../scripts/autopost-model.ts";
import { scheduleLabel, scheduleState } from "../../../scripts/admin-model.ts";
import { clock, stamp } from "../lib/format.ts";
import { Panel, useAdmin } from "./Admin.tsx";
import { ScheduleFields } from "./ScheduleFields.tsx";
import type { Report } from "./report.ts";
import styles from "./Autopost.module.css";

type Props = { report: Report; now:number; online:boolean; open?:()=>void; journal:()=>void };

export function AutopostCard({report,now,online,open,journal}:Props) {
  const config=report.config!;
  const item=config.autopost!;
  const {progress,entries,busy}=report.auto!;
  const admin=useAdmin(config);
  const [confirm,setConfirm]=useState(false);
  const active=item.status==="active";
  const paused=report.pauseAll || report.dual?.pausedAt!=null;
  const stopped=!online || !report.workerOnline || report.run?.status!=="running";
  const timing=autoTiming(item,progress,now,report.nextAt);
  const today=entries.filter(e=>e.state==="confirmed"&&dayStart(e.at)===dayStart(now));
  const status=progress.pending?"Нужна сверка":item.status==="draft"?"Черновик":
    !active?"На паузе":paused?"Общая пауза":stopped?"Планировщик остановлен":
    busy?"Готовим пост":progress.error?"Ошибка подготовки":timing.reserved?"Ждём приветствие":
    !scheduleState(item,now).open?"Вне расписания цикла":timing.nextAt>now?"Ожидает отправки":"Работает";
  const enabled=active&&!paused&&!stopped&&!progress.pending;
  const label=active?"Приостановить автопостинг":item.status==="draft"?"Запустить автопостинг":"Продолжить автопостинг";
  const start=async()=>{
    const saved=await admin.execute("autopostStart",{});
    setConfirm(false);
    return saved;
  };
  return <SummaryCard title="Автопостинг" subtitle={item.target.name}
    status={<StatusPill tone={progress.pending||progress.error?"danger":enabled?"success":"neutral"}>{status}</StatusPill>}
    metrics={[{label:"Постов сегодня",value:today.length},{label:"Следующая позиция",value:(progress.slot+1)+" из 10"}]}
    detail={{label:enabled?"Следующий пост":"Расписание цикла",
      value:enabled?<>{kindLabels[timing.kind]} · <Countdown deadline={timing.nextAt} now={now} zero="Сейчас"/></>:scheduleLabel(item),
      note:enabled?stamp(timing.nextAt)+" · Новосибирск":"Приветствие · 08:02 по Новосибирску"}}>
    <Progress label="Цикл публикаций" value={progress.slot} max={10}/>
    {enabled && report.nextAt>now && <small>Аккаунт доступен с {clock(report.nextAt)} по Новосибирску</small>}
    {progress.error && <Banner tone="warning">{progress.error}</Banner>}
    {admin.notice && <span role="status">{admin.notice}</span>}
    {progress.pending && <Banner tone="warning">Проверьте результат отправки в инфоканале. Сверка доступна в разделе «Автопостинг».</Banner>}
    <div className={styles.actions}>
      <Button variant={active?"secondary":"primary"} loading={admin.busy}
        disabled={!online||(!active&&(paused||stopped||!!progress.pending||!item.checkedAt))}
        onClick={()=>active?admin.execute("autopostPause",{}):setConfirm(true)}>{label}</Button>
      {open && <Button onClick={open}>Настройки</Button>}
      <Button onClick={journal}>Журнал</Button>
    </div>
    {!item.checkedAt && <small>Перед запуском проверьте инфоканал в MAX.</small>}
    {confirm && <ConfirmDialog title={label+"?"} confirmLabel={label} onConfirm={start} onCancel={()=>setConfirm(false)}>
      <p>Получатель — {item.target.name}. Цикл — {scheduleLabel(item)} по Новосибирску.</p>
      <p>Утреннее приветствие выйдет в 08:02 даже вне расписания.</p>
    </ConfirmDialog>}
  </SummaryCard>;
}

const options=Object.entries(kindLabels).filter(([key])=>key!=="greeting").map(([value,label])=>({value,label}));

export function AutopostPanel({report,now,online,journal}:Props) {
  const config=report.config!;
  const item=config.autopost!;
  const auto=report.auto!;
  const admin=useAdmin(config);
  const [draft,setDraft]=useState<Autopost>();
  const [revision,setRevision]=useState(config.revision);
  const [resolution,setResolution]=useState<"autopostConfirm"|"autopostCancel">();
  const pending=auto.progress.pending;
  const edited=draft??item;
  const used=new Set(auto.entries.filter(e=>e.state!=="cancelled"&&dayStart(e.at)===dayStart(now)).map(e=>e.source));
  const update=(patch:Partial<Autopost>)=>{
    if(!draft) setRevision(config.revision);
    setDraft({...edited,...patch});
  };
  const save=async()=>{
    const {start,end,startsAt,endsAt,cycle,sources}=edited;
    if(await admin.execute("autopostSettings",{revision,schedule:{start,end,startsAt,endsAt},cycle,sources:sources.map(s=>s.id)}))
      setDraft(undefined);
  };
  return <Panel {...admin}>
    <div className={styles.layout}>
      <div className={styles.stack}>
        <AutopostCard report={report} now={now} online={online} journal={journal}/>
        <Card title="Получатель">
          <Link href={"https://web.max.ru"+item.target.id} target="_blank" rel="noreferrer">{item.target.name}</Link>
          <p>{item.checkedAt?"Проверено · "+stamp(item.checkedAt)+" (Нск)":"Нужна проверка редактора"}</p>
          <Button disabled={!online||auto.busy||item.status==="active"} onClick={()=>admin.execute("autopostCheck",{})}>Проверить в MAX</Button>
          <Button disabled={!online||!!draft||item.status==="active"||!!pending}
            onClick={()=>admin.execute("autopostPreview",{})}>Показать следующий пост</Button>
          {admin.preview && !draft && item.status!=="active" && <div className={styles.review}>
            <Heading level={3}>{kindLabels[admin.preview.kind]} · {admin.preview.photoCount} фото</Heading>
            {admin.preview.kind==="image"?<span>{admin.preview.source}</span>:
              <Link href={admin.preview.source} target="_blank" rel="noreferrer">Открыть источник</Link>}
            <p>{admin.preview.text}</p>
          </div>}
          {pending && <div className={styles.review}>
            <Heading level={3}>Сверьте публикацию</Heading>
            <p>{kindLabels[pending.kind]} · {stamp(pending.at)} (Нск)</p>
            <p>{pending.content || pending.source}</p>
            <small>Сначала приостановите автопостинг. Проверьте пост в инфоканале.</small>
            <div className={styles.actions}>
              <Button disabled={item.status!=="paused"||!online} onClick={()=>setResolution("autopostConfirm")}>Пост опубликован</Button>
              <Button disabled={item.status!=="paused"||!online} onClick={()=>setResolution("autopostCancel")}>Поста нет</Button>
            </div>
          </div>}
        </Card>
        <Card title="Материалы на сегодня">
          <div className={styles.stack}>
            <span>Картинки из images · {auto.pictures-auto.usedPictures} из {auto.pictures} доступны</span>
            <Disclosure title={"Ссылки · "+(item.links.length-auto.usedLinks)+" из "+item.links.length+" доступны"}>
              <ol className={styles.links}>{item.links.map((url,index)=><li key={url}>
                <Link href={url} target="_blank" rel="noreferrer">Пост {index+1}</Link>
                <small>{used.has(url)?"Использован":"Доступен"}</small>
              </li>)}</ol>
            </Disclosure>
            <Link href={item.greeting} target="_blank" rel="noreferrer">Приветствие · 08:02 по Новосибирску</Link>
            <small>Приветствие выходит вне расписания цикла. Общая пауза останавливает все посты.</small>
          </div>
        </Card>
      </div>
      <div className={styles.stack}>
        <Card title="Порядок публикаций">
          <p>10 постов в час · интервал 6 минут</p>
          <div className={styles.cycle}>
            {edited.cycle.map((kind,index)=><Select key={index} label={"Пост "+(index+1)}
              options={options} value={kind} onChange={value=>update({cycle:edited.cycle.map((k,i)=>i===index?value as Kind:k)})}/>)}
          </div>
          <small>Если материал закончился, планировщик выберет другой доступный пост.</small>
        </Card>
        <Card title="Источники объявлений">
          <div className={styles.stack}>
            {edited.sources.map((source,index)=><div key={source.id} className={styles.source}>
              <Link href={"https://web.max.ru"+source.id} target="_blank" rel="noreferrer">{index+1}. {source.name}</Link>
              <Button disabled={index===0} size="sm" aria-label={"Поднять "+source.name} onClick={()=>{
                const sources=[...edited.sources];
                sources.splice(index,1);
                sources.splice(index-1,0,source);
                update({sources});
              }}>Выше</Button>
            </div>)}
          </div>
        </Card>
        <div className={styles.schedule}>
          <ScheduleFields item={edited} update={update}/>
          {draft && <div className={styles.actions}>
            <Button variant="primary" disabled={!online||auto.busy} onClick={save}>Сохранить настройки</Button>
            <Button onClick={()=>setDraft(undefined)}>Отменить изменения</Button>
          </div>}
        </div>
      </div>
    </div>
    {resolution && pending && <ConfirmDialog title="Подтвердить результат?" confirmLabel={resolution==="autopostConfirm"?"Пост опубликован":"Поста нет"}
      onCancel={()=>setResolution(undefined)} onConfirm={async()=>{
        const saved=await admin.execute(resolution,{entryId:pending.id});
        setResolution(undefined);
        return saved;
      }}>
      <p>{resolution==="autopostConfirm"?"Планировщик зачтёт эту публикацию.":"При возобновлении планировщик сможет повторить отправку."}</p>
    </ConfirmDialog>}
  </Panel>;
}
