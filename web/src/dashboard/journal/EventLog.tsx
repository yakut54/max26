import { useEffect, useState } from "react";
import { Badge, Banner, Button, DateTimePicker, Input, Link, Pagination, Select } from "../../ui/index.ts";
import { apiFetch } from "../../auth/api.ts";
import { stamp } from "../../lib/format.ts";
import { levelLabels, logPageSize, scopeLabels, type LogFilter, type LogPage } from "../../../../scripts/events/event-model.ts";
import type { Report } from "../shared/report.ts";
import styles from "./EventLog.module.css";

const initial:LogFilter={scope:"",level:"",query:"",page:1};
const tones={error:"danger",warning:"warning",info:"info"} as const;

export function EventLog({report,online}:{report:Report;online:boolean}){
  const [filter,setFilter]=useState(initial);
  const [result,setResult]=useState<LogPage>();
  const [failed,setFailed]=useState(false);
  const [refresh,setRefresh]=useState(0);
  const update=(change:Partial<LogFilter>)=>{
    setFilter({...filter,page:1,...change});
    setResult(undefined);
    setFailed(false);
  };
  useEffect(()=>{
    if(!online) return;
    const controller=new AbortController();
    let timer:ReturnType<typeof setTimeout>;
    const read=async()=>{
      try{
        const response=await apiFetch("/admin",{
          method:"POST",headers:{"Content-Type":"application/json"},
          body:JSON.stringify({action:"eventLog",filter}),
          signal:AbortSignal.any([controller.signal,AbortSignal.timeout(15000)]),
        });
        const data=await response.json();
        if(!response.ok||!data.ok||!Array.isArray(data.preview?.rows)) throw Error("Log unavailable");
        if(!controller.signal.aborted){
          setResult(data.preview);
          setFailed(false);
        }
      }catch{
        if(!controller.signal.aborted) setFailed(true);
      }
      if(!controller.signal.aborted&&filter.page===1) timer=setTimeout(read,15000);
    };
    timer=setTimeout(read,250);
    return ()=>{controller.abort();clearTimeout(timer);};
  },[filter,online,refresh]);
  const scopes=[
    {value:"",label:"Все процессы"},
    ...Object.entries(scopeLabels).map(([value,label])=>({value,label})),
    ...(report.config?.campaigns??[]).map(c=>({value:String(c.id),label:"Рассылка "+c.id+" · "+c.name})),
  ];
  return <>
    <div className={styles.filters}>
      <Select aria-label="Процесс" value={filter.scope} options={scopes} onChange={scope=>update({scope})}/>
      <Select aria-label="Уровень события" value={filter.level} onChange={level=>update({level})}
        options={[{value:"",label:"Все уровни"},...Object.entries(levelLabels).map(([value,label])=>({value,label}))]}/>
      <DateTimePicker kind="date" aria-label="Дата события" placeholder="Все даты" value={filter.date}
        onChange={date=>update({date})}/>
      <Input type="search" aria-label="Поиск событий" placeholder="Чат, этап или причина" value={filter.query}
        maxLength={160} clearable onChange={query=>update({query})}/>
      <Button onClick={()=>update(initial)}>Сбросить</Button>
      <Button variant="secondary" disabled={!online} onClick={()=>setRefresh(n=>n+1)}>Обновить</Button>
    </div>
    {(!online||failed)&&<Banner tone="warning">Журнал недоступен. Проверьте подключение к Docker и базе данных.</Banner>}
    {online&&!failed&&!result&&<p role="status">Загружаем события…</p>}
    {result&&<>
      <section className={styles.rows} aria-label="События">
        {result.rows.map(row=><article key={row.id} className={styles.row}>
          <div className={styles.meta}>
            <time dateTime={new Date(row.at).toISOString()}>{stamp(row.at)}</time>
            <Badge variant={tones[row.level]}>{levelLabels[row.level]}</Badge>
          </div>
          <div className={styles.context}>
            <b>{row.campaign?"Рассылка "+row.campaign:scopeLabels[row.scope]}</b>
            {row.scope==="auto" && row.stage==="Поиск объявления" && /^\/-\d+$/.test(row.chatId??"")
              ? <Link href={"https://web.max.ru"+row.chatId} target="_blank" rel="noreferrer">
                  {row.chatName||row.chatId}
                </Link>
              : <span>{row.chatName||row.chatId}</span>}
          </div>
          <div className={styles.message}>
            <small>{row.stage}</small>
            <b>{row.message}</b>
            {row.detail&&<span>{row.detail}</span>}
          </div>
        </article>)}
        {!result.rows.length&&<p>По выбранным условиям событий нет.</p>}
      </section>
      <Pagination page={result.page} total={result.total} pageSize={logPageSize} onChange={page=>update({page})}/>
    </>}
  </>;
}
