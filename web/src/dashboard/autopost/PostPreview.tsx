import { useEffect, useId, useRef, useState } from "react";
import { kindLabels, originalPostUrl, type AutoEntry, type PostPreview as Preview } from "../../../../scripts/autopost/autopost-model.ts";
import { apiFetch } from "../../auth/api.ts";
import { Button, Icon, Link, PreviewImage, Spinner } from "../../ui/index.ts";
import { layered, useAnchoredPopover } from "../../ui/popover.ts";
import styles from "./PostPreview.module.css";
import { replacement } from "./PublicationResult.tsx";

export type PreviewCache = Map<string,Promise<Preview>>;

type PreviewProps = {label:string;cache:PreviewCache} &
  ({url:string;entry?:never} | {entry:AutoEntry;url?:never});

export async function loadPreview(url?:string,entry?:AutoEntry):Promise<Preview>{
  if(entry && !entry.photoCount) return {text:entry.content,thumbnails:[]};
  const request=entry ? {action:"autopostEntryPreview",entryId:entry.id} : {action:"autopostLinkPreview",url};
  const response=await apiFetch("/admin",{
    method:"POST",headers:{"Content-Type":"application/json"},
    body:JSON.stringify(request),
    signal:AbortSignal.timeout(45000),
  });
  const data=await response.json();
  if(!response.ok || !data.ok || !Array.isArray(data.preview?.thumbnails))
    throw Error(data.error||"Не удалось загрузить пост.");
  return data.preview;
}

export function PostPreview({url,entry,label,cache}:PreviewProps){
  const key=entry ? "entry:"+entry.id : url!;
  const original=entry && originalPostUrl(entry);
  const id=useId();
  const owner=useRef<HTMLSpanElement>(null);
  const panel=useRef<HTMLDivElement>(null);
  const [open,setOpen]=useState(false);
  const [preview,setPreview]=useState<Preview>();
  const [error,setError]=useState("");
  const [retry,setRetry]=useState(0);
  const close=()=>setOpen(false);
  const popover=useAnchoredPopover(open,owner,panel,owner,close,false,true);

  useEffect(()=>{
    if(!open) return;
    let current=true;
    setError("");
    let request=cache.get(key);
    if(!request){
      request=loadPreview(url,entry);
      cache.set(key,request);
    }
    request.then(data=>{
      if(current) setPreview(data);
    }).catch(error=>{
      if(cache.get(key)===request) cache.delete(key);
      if(current) setError(error instanceof Error ? error.message : "Не удалось загрузить пост.");
    });
    return ()=>{current=false;};
  },[key,url,entry,open,cache,retry]);

  return <span ref={owner} className={styles.owner} onKeyDown={event=>{
    if(event.key==="Escape" && open) close();
  }}>
    <Button variant="ghost" size="sm" icon={<Icon name="eye" size={18}/>}
      title="Посмотреть пост" aria-label={"Посмотреть · "+label}
      aria-haspopup="dialog" aria-expanded={open} aria-controls={id}
      onPointerDown={popover.onTriggerPointerDown}
      onClick={()=>{if(!popover.takeExpectedClick()) setOpen(value=>!value);}}/>
    {(layered||open) && <div ref={panel} id={id} role="dialog" aria-label={"Предпросмотр · "+label}
      popover={layered?"auto":undefined} className={layered?styles.panel:styles.panel+" "+styles.fallback}>
      <div className={styles.header}>
        <b>{label}{entry && " · "+kindLabels[entry.kind]}</b>
        <Button variant="ghost" size="sm" aria-label="Закрыть предпросмотр" icon={<Icon name="close"/>}
          onClick={close}/>
      </div>
      <div className={styles.content} tabIndex={0}>
        {error ? <div role="alert">
          <p>{error}</p>
          <Button size="sm" onClick={()=>setRetry(value=>value+1)}>Повторить</Button>
        </div> : !preview ? <div role="status" className={styles.loading}><Spinner/>Загружаем пост…</div> :
          <>
            {entry?.plannedKind && entry.plannedKind!==entry.kind && <p>
              По плану · {kindLabels[entry.plannedKind]}. {replacement(entry)?.description}
            </p>}
            {preview.thumbnails.map((src,index)=><PreviewImage key={index} src={src} alt={"Фото "+(index+1)+" · "+label}/>)}
            {entry?.originalText && <b>Перевод на русский</b>}
            {preview.text && <p>{preview.text}</p>}
            {entry?.originalText && <details>
              <summary>Оригинал на тувинском</summary>
              <p>{entry.originalText}</p>
            </details>}
            {entry && entry.photoCount > preview.thumbnails.length && <p>Фото недоступно.</p>}
            {entry?.postUrl && <Link href={entry.postUrl} target="_blank" rel="noreferrer">Открыть публикацию в MAX</Link>}
            {!entry?.postUrl && original &&
              <Link href={original} target="_blank" rel="noreferrer">Открыть исходный пост</Link>}
          </>}
      </div>
    </div>}
  </span>;
}
