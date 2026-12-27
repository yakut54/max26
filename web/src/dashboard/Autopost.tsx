import { useState } from "react";
import { Banner, Button, Card, ConfirmDialog, Countdown, NumberInput, Grid, Heading, Link, Progress, Row, SaveBar, Select, Stack } from "../ui/index.ts";
import { autoTiming, dayStart, kindLabels, maxPostsPerHour, cycleInterval, type Autopost, type Kind } from "../../../scripts/autopost-model.ts";
import { scheduleLabel, scheduleState } from "../../../scripts/admin-model.ts";
import { stamp } from "../lib/format.ts";
import { PublicationCard, PublicationControl } from "./PublicationCard.tsx";
import { Panel, useAdmin } from "./Admin.tsx";
import { AutopostList } from "./AutopostList.tsx";
import { ScheduleFields } from "./ScheduleFields.tsx";
import type { Report } from "./report.ts";
import styles from "./Autopost.module.css";

type Props = { report: Report; now:number; online:boolean };

export function AutopostCard({report,now,online}:Props) {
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
    report.workerFailure?"Восстановление":busy?"Готовим пост":progress.error?"Ошибка подготовки":timing.reserved?"Ждём ежедневный пост":
    !scheduleState(item,now).open?"Вне расписания цикла":timing.nextAt>now?"Ожидает отправки":"Работает";
  const enabled=active&&!paused&&!stopped&&!progress.pending&&!report.workerFailure;
  const label=item.status==="draft"?"Запустить автопостинг":"Продолжить автопостинг";
  const start=async()=>{
    const saved=await admin.execute("autopostStart",{});
    setConfirm(false);
    return saved;
  };
  return <PublicationCard title="Автопостинг" subtitle={item.target.name} initial="А"
    status={status} tone={progress.pending||progress.error?"danger":active&&report.workerFailure?"warning":enabled?"success":"neutral"}
    metrics={[{label:"Постов сегодня",value:today.length},{label:"Следующая позиция",value:(progress.slot+1)+" из "+item.cycle.length}]}
    progress={{label:"Цикл публикаций",value:progress.slot,max:item.cycle.length}}
    timer={enabled && Number.isFinite(timing.nextAt) ? {
      label:progress.error?"До повторной попытки":"До следующей попытки",
      value:<span role="timer" aria-label="Автопостинг · До следующей попытки">
        <Countdown deadline={timing.nextAt} now={now} zero="Сейчас"/>
      </span>,
      note:stamp(timing.nextAt)+" · Новосибирск"
    } : undefined}
    detail={{label:enabled?"Следующий пост":"Расписание цикла",
      value:enabled?kindLabels[timing.kind]:scheduleLabel(item),
      note:enabled?undefined:"Ежедневные посты · 08:02 и 14:02 по Новосибирску"}}
    control={<PublicationControl title="Автопостинг" action={active?"pause":item.status==="draft"?"start":"resume"}
      loading={admin.busy} disabled={!online||(!active&&(paused||stopped||!!progress.pending||!item.checkedAt))}
      onClick={()=>active?admin.execute("autopostPause",{}):setConfirm(true)}/>}>
    {progress.error && <Banner tone="warning">{progress.error}</Banner>}
    {progress.pending && <Banner tone="warning">Проверьте результат отправки в канале. Сверка доступна в разделе «Автопостинг».</Banner>}
    {!item.checkedAt && <small>Перед запуском проверьте канал в MAX.</small>}
    {confirm && <ConfirmDialog title={label+"?"} confirmLabel={label} onConfirm={start} onCancel={()=>setConfirm(false)}>
      <p>Получатель — {item.target.name}. Цикл — {scheduleLabel(item)} по Новосибирску.</p>
      <p>Приветствие в 08:02 и рекламный баннер в 14:02 выходят вне расписания цикла.</p>
    </ConfirmDialog>}
  </PublicationCard>;
}

const options=Object.entries(kindLabels).filter(([key])=>key!=="greeting" && key!=="banner").map(([value,label])=>({value,label}));

export function AutopostPanel({report,now,online}:Props) {
  const config=report.config!;
  const item=config.autopost!;
  const auto=report.auto!;
  const admin=useAdmin(config);
  const [draft,setDraft]=useState<Autopost>();
  const [revision,setRevision]=useState(config.revision);
  const [resolution,setResolution]=useState<"autopostConfirm"|"autopostCancel">();
  const [smaller,setSmaller]=useState<number>();
  const [expanded,setExpanded]=useState(false);
  const pending=auto.progress.pending;
  const edited=draft??item;
  const used=new Set(auto.entries.filter(e=>e.state!=="cancelled"&&dayStart(e.at)===dayStart(now)).map(e=>e.source));
  const update=(patch:Partial<Autopost>)=>{
    if(!draft) setRevision(config.revision);
    setDraft({...edited,...patch});
  };
  const save=async()=>{
    const {start,end,startsAt,endsAt,cycle,sources,links}=edited;
    if(await admin.execute("autopostSettings",{revision,schedule:{start,end,startsAt,endsAt},cycle,sources,links}))
      setDraft(undefined);
  };
  function resize(size:number) {
    update({cycle:Array.from({length:size},(_,i)=>edited.cycle[i]??"listing")});
    setSmaller(undefined);
  }
  const length=edited.cycle.length;
  const windowMinutes=((edited.end??1380)-(edited.start??360)+1440)%1440||1440;
  const positions=Math.ceil(windowMinutes*60000/cycleInterval(length));
  const usedLinks=edited.links.filter(link=>used.has(link)).length;
  return <Panel {...admin}>
    <Grid>
      <Stack>
        <AutopostCard report={report} now={now} online={online}/>
        <Card title="Получатель">
          <Link href={"https://web.max.ru"+item.target.id} target="_blank" rel="noreferrer">{item.target.name}</Link>
          <p>{item.checkedAt?"Проверено · "+stamp(item.checkedAt)+" (Нск)":"Нужна проверка редактора"}</p>
          <Row className={styles.actions}>
            <Button disabled={!online||auto.busy||item.status==="active"} onClick={()=>admin.execute("autopostCheck",{})}>Проверить в MAX</Button>
            <Button disabled={!online||!!draft||item.status==="active"||!!pending}
              onClick={()=>admin.execute("autopostPreview",{})}>Показать следующий пост</Button>
          </Row>
          {admin.preview && !draft && item.status!=="active" && <Stack className={styles.review}>
            <Heading level={3}>{kindLabels[admin.preview.kind]} · {admin.preview.photoCount} фото</Heading>
            {admin.preview.kind==="image"?<span>{admin.preview.source}</span>:
              <Link href={admin.preview.source} target="_blank" rel="noreferrer">Открыть источник</Link>}
            <p>{admin.preview.text}</p>
          </Stack>}
          {pending && <Stack className={styles.review}>
            <Heading level={3}>Сверьте публикацию</Heading>
            <p>{kindLabels[pending.kind]} · {stamp(pending.at)} (Нск)</p>
            <p>{pending.content || pending.source}</p>
            <small>Сначала приостановите автопостинг. Проверьте пост в канале.</small>
            <Row className={styles.actions}>
              <Button disabled={item.status!=="paused"||!online} onClick={()=>setResolution("autopostConfirm")}>Пост опубликован</Button>
              <Button disabled={item.status!=="paused"||!online} onClick={()=>setResolution("autopostCancel")}>Поста нет</Button>
            </Row>
          </Stack>}
        </Card>
        <Card title="Материалы на сегодня">
          <span>Картинки из images · {auto.pictures-auto.usedPictures} из {auto.pictures} доступны</span>
          <AutopostList title={"Ссылки · "+(edited.links.length-usedLinks)+" из "+edited.links.length+" доступны"}
            type="link" revision={draft?revision:config.revision}
            entries={edited.links.map(url=>({url,name:"Пост",status:used.has(url)?"Использован":"Доступен"}))}
            onChange={rows=>update({links:rows.map(row=>row.url)})}/>
          <Link href={item.greeting} target="_blank" rel="noreferrer">Приветствие · 08:02 по Новосибирску</Link>
          {item.banner && <Link href={item.banner} target="_blank" rel="noreferrer">Здесь могла бы быть ваша реклама · 14:02 по Новосибирску</Link>}
          <small>Ежедневные посты выходят вне расписания цикла. Общая пауза останавливает все посты.</small>
        </Card>
      </Stack>
      <Stack>
        <Card title="Порядок публикаций">
          <NumberInput label="Публикаций в час" value={length} min={1} max={maxPostsPerHour}
            onChange={size=>{if(typeof size==="number" && Number.isInteger(size) && size>=1 && size<=maxPostsPerHour){
              if(size<length)setSmaller(size);else resize(size);
            }}}/>
          {smaller!==undefined && <ConfirmDialog title="Сократить цикл?" confirmLabel="Сократить" onCancel={()=>setSmaller(undefined)}
            onConfirm={async()=>{resize(smaller);return true;}}>
            В черновике останутся первые {smaller} позиций. Будет удалено позиций · {length-smaller}.
          </ConfirmDialog>}
          <small>Интервал · {Math.floor(cycleInterval(length)/60000)} мин {Math.floor(cycleInterval(length)/1000)%60} сек</small>
          <Grid columns="pair">
            {edited.cycle.slice(0,expanded ? length : 4).map((kind,index)=><Select key={index} label={"Пост "+(index+1)}
              options={options} value={kind} onChange={value=>update({cycle:edited.cycle.map((k,i)=>i===index?value as Kind:k)})}/>)}
          </Grid>
          {length>4 && <Button aria-expanded={expanded} onClick={()=>setExpanded(!expanded)}>
            {expanded ? "Свернуть" : "Показать остальные · "+(length-4)}
          </Button>}
          <small>Если материал закончился, планировщик выберет другой доступный пост.</small>
        </Card>
        <Card title="Источники объявлений">
          <AutopostList type="source" revision={draft?revision:config.revision} title={"Чаты · "+edited.sources.length}
            entries={edited.sources.map(source=>({source,name:source.name,url:"https://web.max.ru"+source.id,status:source.paused?"На паузе":"В поиске"}))}
            onChange={rows=>update({sources:rows.map(row=>row.source!)})}/>
        </Card>
        <Card>
          <ScheduleFields item={edited} update={update}/>
        </Card>
        <Card title="Расход за полное дневное окно">
          {options.map(({value,label})=>{
            const count=edited.cycle.filter(kind=>kind===value).length;
            const total=Math.floor(positions/length)*count+edited.cycle.slice(0,positions%length).filter(kind=>kind===value).length;
            const stock=value==="image"?auto.pictures:value==="link"?edited.links.length:undefined;
            return <Row key={value} spread><b>{label}</b><span>{count} в час · {total} за окно{stock!==undefined?" · В запасе "+stock:""}</span></Row>;
          })}
          <small>План с первой позиции. Замены и задержки могут изменить расход.</small>
        </Card>
      </Stack>
    </Grid>
    {draft && <SaveBar>
      <Button variant="primary" disabled={!online||auto.busy||admin.busy||!!pending} onClick={save}>Сохранить настройки</Button>
      <Button onClick={()=>setDraft(undefined)}>Отмена</Button>
    </SaveBar>}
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
