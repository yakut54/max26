import { useState } from "react";
import { Button, Card, ConfirmDialog, NumberInput, Grid, Heading, Link, Row, SaveBar, Select, Stack, Switch } from "../../ui/index.ts";
import { dayStart, kindLabels, maxPostsPerCycle, maxPeriodHours, cycleInterval, type Autopost } from "../../../../scripts/autopost/autopost-model.ts";
import { windowLength, windowMinutes } from "../../../../scripts/admin/admin-model.ts";
import { formatCountdown, stamp } from "../../lib/format.ts";
import { Panel, useAdmin } from "../shared/Admin.tsx";
import { AutopostList } from "./AutopostList.tsx";
import { CyclePositions } from "./CyclePositions.tsx";
import { ScheduledPosts } from "./ScheduledPosts.tsx";
import { ScheduleFields } from "../shared/ScheduleFields.tsx";
import styles from "./Autopost.module.css";
import { type Props, materialCount, AutopostCard } from "./AutopostCard.tsx";

const options=Object.entries(kindLabels).filter(([key])=>["listing","image","link"].includes(key)).map(([value,label])=>({value,label}));
const hourOptions=Array.from({length:maxPeriodHours},(_,index)=>{
  const hours=index+1;
  return {value:String(hours),label:hours+" "+(hours===1?"час":hours===5?"часов":"часа")};
});

function settingsOf(item:Autopost) {
  const {start,end}=windowMinutes(item);
  return {
    schedule:{start,end,startsAt:item.startsAt,endsAt:item.endsAt},
    periodHours:item.periodHours??1,
    cycle:item.cycle,
    listingReplacement:item.listingReplacement??null,
    links:item.links,
    sources:item.sources.map(source=>({
      id:source.id,name:source.name,paused:!!source.paused,
    })),
  };
}

export function AutopostPanel({report,now,online}:Props) {
  const config=report.config!;
  const item=config.autopost!;
  const auto=report.auto!;
  const admin=useAdmin(config);
  const [draft,setDraft]=useState<{original:Autopost;item:Autopost;revision:number}>();
  const [saved,setSaved]=useState<{item:Autopost;revision:number}>();
  const [resolution,setResolution]=useState<"autopostConfirm"|"autopostCancel">();
  const [smaller,setSmaller]=useState<number>();
  const [sizeInput,setSizeInput]=useState<number|"">();
  const pending=auto.progress.pending;
  const waiting=saved?.revision===config.revision;
  const current=waiting?saved.item:item;
  const edited=draft?.item??current;
  const revision=draft?.revision??config.revision;
  const used=new Map(auto.entries.filter(e=>e.kind==="link" && e.state==="confirmed" && dayStart(e.at)===dayStart(now))
    .map(e=>[e.source,e.at]));
  const update=(patch:Partial<Autopost>)=>{
    const original=draft?.original??current;
    const next={...edited,...patch};
    const changed=JSON.stringify(settingsOf(next))!==JSON.stringify(settingsOf(original));
    setDraft(changed?{original,item:next,revision}:undefined);
  };
  const save=async(settings:Autopost)=>{
    if(await admin.execute("autopostSettings",{revision,...settingsOf(settings)})){
      setSaved({item:settings,revision:config.revision});
      setDraft(undefined);
    }
  };
  function resize(size:number) {
    update({cycle:Array.from({length:size},(_,i)=>edited.cycle[i]??"listing")});
    setSmaller(undefined);
  }
  const length=edited.cycle.length;
  function applySize(size:number|""){
    setSizeInput(undefined);
    if(size==="" || !Number.isInteger(size) || size<1 || size>maxPostsPerCycle || size===length) return;
    if(size<length) setSmaller(size);
    else resize(size);
  }
  const hours=edited.periodHours??1;
  const interval=cycleInterval(length,hours);
  const positions=Math.ceil(windowLength(edited)*60000/interval);
  const reservedLinks=new Set(auto.entries.filter(e=>e.kind==="link" && dayStart(e.at)===dayStart(now) &&
    (e.state==="pending"||e.state==="unconfirmed")).map(e=>e.source));
  const usedLinks=edited.links.filter(link=>used.has(link)).length;
  const reservedCount=edited.links.filter(link=>reservedLinks.has(link)&&!used.has(link)).length;
  const linkCount=reservedCount
    ? "Сегодня использовано "+usedLinks+" из "+edited.links.length+" · Исключено "+reservedCount+" · Осталось "+(edited.links.length-usedLinks-reservedCount)
    : materialCount(usedLinks,edited.links.length);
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
          {pending && item.status==="paused" && <Stack className={styles.review}>
            <Heading level={3}>Сверьте публикацию</Heading>
            <p>{kindLabels[pending.kind]} · {stamp(pending.at)} (Нск)</p>
            <p>{pending.content || pending.source}</p>
            <small>Проверьте пост в канале.</small>
            <Row className={styles.actions}>
              <Button disabled={item.status!=="paused"||!online} onClick={()=>setResolution("autopostConfirm")}>Пост опубликован</Button>
              <Button disabled={item.status!=="paused"||!online} onClick={()=>setResolution("autopostCancel")}>Поста нет</Button>
            </Row>
          </Stack>}
        </Card>
        <Card title="Материалы на сегодня">
          <span>Картинки из images · {materialCount(auto.usedPictures,auto.pictures)}</span>
          <AutopostList title={"Ссылки · "+linkCount}
            type="link" revision={revision}
            entries={edited.links.map(url=>({url,name:"Пост",usedAt:used.get(url),
              status:reservedLinks.has(url)?"Исключён до конца суток":"Доступен"}))}
            onChange={rows=>update({links:rows.map(row=>row.url)})}/>
          {item.greeting && <Link href={item.greeting} target="_blank" rel="noreferrer">Приветствие · 08:02 по Новосибирску</Link>}
          {item.banner && <Link href={item.banner} target="_blank" rel="noreferrer">Здесь могла бы быть ваша реклама · 14:02 по Новосибирску</Link>}
          {(item.greeting || item.banner) && <small>Ежедневные посты выходят вне расписания цикла. Общая пауза останавливает все посты.</small>}
        </Card>
        <ScheduledPosts paused={item.status==="paused"} posts={item.scheduled} retries={auto.progress.paidRetries} entries={auto.entries} now={now} revision={config.revision} admin={admin}
          disabled={!online||!!draft||auto.busy||!!pending||waiting||admin.busy}/>
      </Stack>
      <Stack>
        <Card title="Порядок публикаций">
          <Grid columns="pair">
            <NumberInput label="Сколько постов" value={sizeInput??length} min={1} max={maxPostsPerCycle}
              onChange={setSizeInput} onStep={applySize}
              onBlur={()=>{if(sizeInput!==undefined) applySize(sizeInput)}}
              onKeyDown={event=>{if(event.key==="Enter") event.currentTarget.blur()}}/>
            <Select label="За сколько часов" options={hourOptions} value={String(hours)}
              onChange={value=>update({periodHours:Number(value)})}/>
          </Grid>
          {smaller!==undefined && <ConfirmDialog title="Сократить цикл?" confirmLabel="Сократить" onCancel={()=>setSmaller(undefined)}
            onConfirm={async()=>{resize(smaller);return true;}}>
            В черновике останутся первые {smaller} позиций. Будет удалено позиций · {length-smaller}.
          </ConfirmDialog>}
          <small>Интервал между постами · {formatCountdown(Math.round(interval/1000)*1000,"Сейчас")}. После последнего поста порядок повторяется без дополнительной паузы.</small>
          <CyclePositions report={report} now={now} online={online} cycle={edited.cycle} periodHours={hours}
            options={options} onChange={cycle=>update({cycle})}/>
          <Switch checked={!!edited.listingReplacement}
            onChange={enabled=>update({listingReplacement:enabled?"image":undefined})}>
            Разрешить замену объявления
          </Switch>
          {edited.listingReplacement && <Select label="Чем заменить объявление"
            options={options.filter(item=>item.value!=="listing")} value={edited.listingReplacement}
            onChange={value=>update({listingReplacement:value==="link"?"link":"image"})}/>}
          <small>{edited.listingReplacement
            ? "Если объявления и выбранной замены нет, поиск повторится через минуту."
            : "Если объявления нет, поиск повторится через минуту на той же позиции."}</small>
        </Card>
        <Card title="Источники объявлений">
          <small>До 25 последних сообщений за час в каждом чате. Начало поиска за день · 05:00 по Новосибирску.</small>
          <AutopostList type="source" revision={revision} title={"Чаты · "+edited.sources.length}
            onSearchChange={draft?undefined:(id,enabled)=>save({...edited,
              sources:edited.sources.map(source=>source.id===id?{...source,paused:!enabled}:source)})}
            searchDisabled={!online||auto.busy||!!pending||waiting}
            entries={edited.sources.map(source=>({source,name:source.name,url:"https://web.max.ru"+source.id,status:source.paused?"На паузе":"В поиске"}))}
            onChange={rows=>update({sources:rows.map(row=>row.source!)})}/>
        </Card>
        <Card>
          <ScheduleFields item={edited} update={update}/>
          <small>Приветствие и ежедневный баннер выходят отдельно от этого расписания.</small>
        </Card>
        <Card title="Расход за полное дневное окно">
          {options.map(({value,label})=>{
            const count=edited.cycle.filter(kind=>kind===value).length;
            const total=Math.floor(positions/length)*count+edited.cycle.slice(0,positions%length).filter(kind=>kind===value).length;
            const stock=value==="image"?auto.pictures:value==="link"?edited.links.length:undefined;
            return <Row key={value} spread><b>{label}</b><span>{count} за {hourOptions[hours-1].label} · {total} за окно{stock!==undefined?" · В запасе "+stock:""}</span></Row>;
          })}
          <small>План с первой позиции. Замены и задержки могут изменить расход.</small>
        </Card>
      </Stack>
    </Grid>
    {draft && <SaveBar onDiscard={()=>setDraft(undefined)}>
      <Button variant="primary" disabled={!online||auto.busy||admin.busy||!!pending||waiting} onClick={()=>save(edited)}>Сохранить</Button>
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
