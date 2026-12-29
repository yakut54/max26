import { useRef, useState } from "react";
import { PostPreview, type PreviewCache } from "./PostPreview.tsx";
import { Button, Checkbox, Disclosure, Icon, Link, NumberInput, Pagination, Row, Stack, Switch, Textarea, useToast } from "../../ui/index.ts";
import { clock } from "../../lib/format.ts";
import { slicePage } from "../../lib/pagination.ts";
import styles from "./Autopost.module.css";
import type { Source } from "../../../../scripts/autopost/autopost-model.ts";

type Entry = {url:string; name:string; source?:Source; status?:string; usedAt?:number};
type Check = {url?:string; text?:string; photoCount?:number; id?:string; name?:string};
type Props = {
  title:string; type:"link"|"source"; entries:Entry[]; revision:number;
  onChange:(entries:Entry[])=>void;
  onSearchChange?:(id:string,enabled:boolean)=>Promise<void>;
  searchDisabled?:boolean;
};
const linksPerPage = 10;

export function AutopostList({title,type,entries,revision,onChange,onSearchChange,searchDisabled}:Props) {
  const [edit,setEdit]=useState<number|null>(null);
  const [input,setInput]=useState("");
  const [checked,setChecked]=useState<Check[]>([]);
  const notify=useToast();
  const [busy,setBusy]=useState(false);
  const [drag,setDrag]=useState<number|null>(null);
  const [page,setPage]=useState(1);
  const previews=useRef<PreviewCache>(new Map());
  const source=type==="source";
  const visible=source ? {rows:entries,start:0,page:1,pages:1} : slicePage(entries,page,linksPerPage);
  function start(index:number) {
    setEdit(index);
    setInput(entries[index]?.url??"");
    setChecked([]);
  }
  function move(from:number,to:number) {
    if(to<0||to>=entries.length||from===to) return;
    const next=[...entries];
    next.splice(to,0,...next.splice(from,1));
    onChange(next);
  }
  async function check() {
    setBusy(true);
    setChecked([]);
    let dismiss = notify("Проверяем в MAX…", "info", 0);
    try {
      const urls=input.trim().split(/\s+/);
      if(!input.trim() || ((source || edit!==-1) && urls.length!==1)) throw Error("Укажите одну ссылку MAX.");
      const others=entries.filter((_,i)=>i!==edit);
      const results:Check[]=[];
      for(const url of urls) {
        if(urls.length>1) {
          dismiss();
          dismiss = notify("Проверяем в MAX · "+(results.length+1)+" из "+urls.length, "info", 0);
        }
        if(others.some(item=>item.url===url)||results.some(item=>item.url===url)) throw Error("Ссылка уже есть в списке.");
        const response=await fetch("/admin",{method:"POST",headers:{"Content-Type":"application/json","X-Max26-Control":"1"},
          body:JSON.stringify({action:source?"autopostInspectSource":"autopostInspectLink",revision,url}),signal:AbortSignal.timeout(65000)});
        if(!response.ok) throw Error("Не удалось проверить ссылку в MAX.");
        const data=await response.json();
        if(!data.ok) throw Error(data.error);
        if(!source) previews.current.delete(url);
        const item:Check=data.preview;
        if(source && others.some(entry=>entry.source?.id===item.id)) throw Error("Чат уже есть в списке.");
        results.push({...item,url:source?"https://web.max.ru"+item.id:url});
      }
      setChecked(results);
      notify(source ? "Источник доступен · "+results[0].name :
        results.length===1 ? "Пост доступен · "+results[0].photoCount+" фото" :
        "Проверено ссылок · "+results.length+" из "+urls.length);
    } catch(e) { notify(e instanceof Error?e.message:"Ошибка проверки.", "danger"); }
    finally { dismiss(); setBusy(false); }
  }
  function accept() {
    if(edit===null) return;
    const next=[...entries];
    const rows=checked.map(item=>({url:item.url!,name:item.name??"Пост",source:source?
      {...entries[edit]?.source,id:item.id!,name:item.name!}:undefined}));
    next.splice(edit===-1?next.length:edit,edit===-1?0:1,...rows);
    if(!source && edit===-1) setPage(Math.ceil(next.length/linksPerPage));
    onChange(next);
    setEdit(null);
  }
  const editor = <Stack className={styles.review}>
    <Textarea autoFocus label={source?"Ссылка MAX":edit===-1?"Ссылки MAX, по одной в строке":"Пост "+(edit!+1)+" · Ссылка MAX"} value={input} disabled={busy}
      onChange={value=>{setInput(value);setChecked([]);}}/>
    {checked.map(item=><small key={item.url}>{source?item.name:(item.text?.slice(0,200)||"Без подписи")+" · Фото "+item.photoCount}</small>)}
    <Row><Button loading={busy} onClick={check}>Проверить в MAX</Button>
      <Button disabled={busy||!checked.length} onClick={accept}>Применить к списку</Button>
      <Button disabled={busy} onClick={()=>setEdit(null)}>Отмена</Button></Row>
  </Stack>;
  return <Disclosure title={title} className={styles.list}>
    <Stack>
      <Button disabled={edit!==null} onClick={()=>start(-1)}>{source?"Добавить источник":"Добавить ссылки"}</Button>
      {edit===-1 && editor}
      {!source && edit!==null && edit>=0 && editor}
      <div className={source?styles.sources:styles.links}>
      {visible.rows.map((entry,offset)=>{
        const index=visible.start+offset;
        const label=source?entry.name:"Пост "+(index+1);
        return <div className={source?styles.entry:styles.post} data-used={entry.usedAt!==undefined || undefined}
        key={entry.url} draggable={source && edit===null}
        onDragStart={()=>setDrag(index)} onDragEnd={()=>setDrag(null)} onDragOver={event=>{if(drag!==null)event.preventDefault();}}
        onDrop={event=>{event.preventDefault();if(drag!==null)move(drag,index);setDrag(null);}}>
        <Row spread>
          <Link href={entry.url} target="_blank" rel="noreferrer">{label}</Link>
          {!source && <PostPreview url={entry.url} label={label} cache={previews.current}/>}
          {entry.usedAt!==undefined ? <small className={styles.used}>
            <Icon name="check" size={14}/> Использован сегодня
            <time dateTime={new Date(entry.usedAt).toISOString()}>{clock(entry.usedAt)} · Нск</time>
          </small> : <small>{entry.status}</small>}
        </Row>
        <Row>
          <Button size="sm" aria-label={"Изменить · "+label} disabled={edit!==null} onClick={()=>start(index)}>Изменить</Button>
          <Button size="sm" aria-label={"Удалить · "+label} disabled={edit!==null} onClick={()=>{
            const next=entries.filter((_,i)=>index!==i);
            previews.current.delete(entry.url);
            if(!source) setPage(Math.min(visible.page,Math.max(1,Math.ceil(next.length/linksPerPage))));
            onChange(next);
          }}>Удалить</Button>
          {source && <>
            <Button size="sm" disabled={edit!==null||index===0} onClick={()=>move(index,index-1)}>Выше</Button>
            <Button size="sm" disabled={edit!==null||index===entries.length-1} onClick={()=>move(index,index+1)}>Ниже</Button>
          </>}
        </Row>
        {source && edit===index && editor}
        {entry.source && <SourceFields item={entry.source} onSearchChange={onSearchChange}
          searchDisabled={searchDisabled||edit!==null} update={patch=>onChange(entries.map((row,i)=>
          i===index?{...row,source:{...entry.source!,...patch}}:row))}/>}
      </div>})}
      </div>
      {visible.pages>1 && edit===null && <Pagination compact ariaLabel="Страницы ссылок"
        page={visible.page} pageSize={linksPerPage} total={entries.length} onChange={setPage}/>}
    </Stack>
  </Disclosure>;
}

function SourceFields({item,update,onSearchChange,searchDisabled}:Pick<Props,"onSearchChange"|"searchDisabled">&{
  item:Source;update:(patch:Partial<Source>)=>void;
}) {
  const control=useRef<HTMLInputElement>(null);
  async function changeSearch(value:boolean) {
    await onSearchChange?.(item.id,value);
    requestAnimationFrame(()=>{
      if(document.activeElement===document.body) control.current?.focus({preventScroll:true});
    });
  }
  return <Disclosure title="Настройки источника">
    {onSearchChange
      ? <Switch ref={control} checked={!item.paused} disabled={searchDisabled}
          onChange={changeSearch}>Искать объявления</Switch>
      : <Checkbox checked={!item.paused} onChange={value=>update({paused:!value})}>Искать объявления</Checkbox>}
    <small>{onSearchChange?"Изменение сохраняется сразу.":"Нажмите «Сохранить», чтобы применить изменения."}</small>
    <NumberInput label="Искать среди последних загруженных сообщений" min={1} max={100} value={item.limit??25}
      onChange={value=>{if(typeof value==="number" && Number.isInteger(value) && value>=1 && value<=100)update({limit:value});}}/>
  </Disclosure>;
}
