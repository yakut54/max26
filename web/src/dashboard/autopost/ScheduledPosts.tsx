import { useRef, useState } from "react";
import { Button, Card, ConfirmDialog, DateTimePicker, Dialog, Disclosure, Icon, Input, Link, Pagination, Row, Stack, Switch, useToast } from "../../ui/index.ts";
import { dayOf, minuteOf, moment } from "../../lib/calendar.ts";
import { clock, stamp } from "../../lib/format.ts";
import { slicePage } from "../../lib/pagination.ts";
import type { AutoEntry, ScheduledPost } from "../../../../scripts/autopost/autopost-model.ts";
import { scheduledRows, type ScheduledRow } from "./scheduled-rows.ts";
import { loadPreview, PostPreview, type PreviewCache } from "./PostPreview.tsx";
import type { useAdmin } from "../shared/Admin.tsx";
import styles from "./Autopost.module.css";

type Props = {
  paused: boolean;
  posts?: ScheduledPost[];
  entries: AutoEntry[];
  retries?: Record<number,number>;
  now: number;
  admin: ReturnType<typeof useAdmin>;
  disabled: boolean;
  revision: number;
};

function label(post: ScheduledPost) {
  return stamp(post.at).slice(0,-3) + (post.daily ? " · Ежедневно" : "");
}

const labels={sent:"Отправлено",unconfirmed:"Не подтверждено",pending:"Сверяем",held:"Перенести",late:"Задержка",next:"Следующий",queued:"В очереди"};

export function ScheduledPosts({paused, posts, entries, retries, now, admin, disabled, revision}:Props) {
  const [editor,setEditor]=useState<{post?:ScheduledPost;revision:number}>();
  const [resolution,setResolution]=useState<{id:number;confirmed:boolean}>();
  const [remove,setRemove]=useState<ScheduledPost>();
  const [page,setPage]=useState(1);
  const cache=useRef<PreviewCache>(new Map());
  const {next,today,previous}=scheduledRows(posts,entries,now,retries);
  const [olderPage,setOlderPage]=useState(1);
  const older=slicePage(previous,olderPage,6);
  const visible=slicePage(next,page,6);
  const [historyPage,setHistoryPage]=useState(1);
  const history=slicePage(today,historyPage,6);
  const start=(post?:ScheduledPost)=>setEditor({post,revision});
  function row({post,entry,status}:ScheduledRow) {
    const title=label(post);
    const editable=!entry;
    const state=status==="next"?"current":status==="sent"?"done":status;
    return <div key={post.at} className={styles.position} data-state={state} aria-current={status==="next"?"step":undefined}>
      <div className={styles.positionLabel}>
        <Link href={entry?.postUrl??post.url} target="_blank" rel="noreferrer">{title}</Link>
        <span className={styles.positionStatus}>
          {status==="sent" && <Icon name="check" size={14}/>}
          {labels[status]}
        </span>
        <PostPreview url={post.url} label={title} cache={cache.current}/>
      </div>
      {status==="sent" && entry && <small>Время отправки · {clock(entry.at)} · Новосибирск</small>}
      {status==="late" && <small>Пост в очереди. {retries?.[post.at] && retries[post.at]>now
        ? "Повтор в "+clock(retries[post.at])+" по Новосибирску." : "Ожидает отправки."}</small>}
      {status==="unconfirmed" && entry && (paused ? <Row>
        <Button size="sm" disabled={disabled} onClick={()=>setResolution({id:entry.id,confirmed:true})}>Уже вышел</Button>
        <Button size="sm" disabled={disabled} onClick={()=>setResolution({id:entry.id,confirmed:false})}>Вернуть в очередь</Button>
      </Row> : <small>Проверьте канал. Для сверки приостановите автопостинг.</small>)}
      {editable && <Row className={styles.scheduleActions}>
        <Button size="sm" disabled={disabled} aria-label={"Изменить · "+title} onClick={()=>start(post)}>{status==="held"?"Назначить время":"Изменить"}</Button>
        <Button size="sm" disabled={disabled} aria-label={"Удалить · "+title} onClick={()=>setRemove(post)}>Удалить</Button>
      </Row>}
    </div>;
  }

  return <Card title="Посты по расписанию">
    <small>Платные посты выходят первыми. Время по Новосибирску (UTC+7). Общая пауза останавливает отправку.</small>
    {previous.length>0 && <Disclosure title={"Прошлые даты · требуют проверки · "+previous.length}>
      <Stack>
        <small>Проверьте канал. Если пост ещё нужен, назначьте новое время.</small>
        {older.rows.map(row)}
        {older.pages>1 && <Pagination compact ariaLabel="Прошлые даты" page={older.page}
          pageSize={6} total={previous.length} onChange={setOlderPage}/>}
      </Stack>
    </Disclosure>}
    <Button disabled={disabled} onClick={()=>start()}>Добавить пост</Button>
    {visible.rows.map(row)}
    {visible.pages>1 && <Pagination compact ariaLabel="Страницы расписания"
      page={visible.page} pageSize={6} total={next.length} onChange={setPage}/>}
    {today.length>0 && <Disclosure title={"За сегодня · Отправлено "+today.filter(row=>row.status==="sent").length+" из "+today.length}>
      <Stack>
        {history.rows.map(row)}
        {history.pages>1 && <Pagination compact ariaLabel="Страницы истории расписания"
          page={history.page} pageSize={6} total={today.length} onChange={setHistoryPage}/>}
      </Stack>
    </Disclosure>}
    {editor && <ScheduleEditor post={editor.post} now={now} busy={admin.busy} disabled={disabled}
      close={()=>setEditor(undefined)} save={async values=>{
        const saved=await admin.execute("autopostSchedule",{
          ...values,revision:editor.revision,replaceAt:editor.post?.at,
        },"Расписание сохранено");
        if(saved){setEditor(undefined);setPage(1);}
      }}/>}
    {resolution && <ConfirmDialog title={resolution.confirmed?"Подтвердить публикацию?":"Разрешить повторную отправку?"}
      confirmLabel="Подтвердить" onCancel={()=>setResolution(undefined)} onConfirm={async()=>{
        const saved=await admin.execute(resolution.confirmed?"autopostConfirm":"autopostCancel",{entryId:resolution.id,revision});
        if(saved)setResolution(undefined);
        return saved;
      }}>
      {resolution.confirmed?"Подтвердите, что нашли пост в канале.":"Проверьте, что пост отсутствует в канале. Для прошлой даты назначьте новое время."}
    </ConfirmDialog>}
    {remove && <ConfirmDialog title="Удалить из расписания?" confirmLabel="Удалить" onCancel={()=>setRemove(undefined)}
      onConfirm={async()=>{
        const saved=await admin.execute("autopostRemoveSchedule",{replaceAt:remove.at,revision},"Пост удалён из расписания");
        if(saved)setRemove(undefined);
        return saved;
      }}>
      {label(remove)} · Новосибирск. Планировщик отменит эту отправку.
    </ConfirmDialog>}
  </Card>;
}

function ScheduleEditor({post,now,busy,disabled,close,save}:{
  post?:ScheduledPost; now:number; busy:boolean; disabled:boolean; close:()=>void;
  save:(data:{url:string;daily:boolean;times:number[]})=>Promise<void>;
}) {
  const [url,setUrl]=useState(post?.url??"");
  const [checked,setChecked]=useState("");
  const [checking,setChecking]=useState(false);
  const [daily,setDaily]=useState(!!post?.daily);
  const [times,setTimes]=useState([post && post.at>now ? post.at : Math.floor(now/3600000)*3600000+3600000]);
  const notify=useToast();
  const min=Math.floor(now/60000)*60000+60000;
  const next=(value:number)=>{
    const at=moment(dayOf(now),minuteOf(value));
    return at<min ? at+86400000 : at;
  };
  const planned=daily?times.map(next):times;
  const invalid=planned.some(at=>at<min) || new Set(planned).size!==planned.length;
  async function check() {
    setChecking(true);
    setChecked("");
    try{
      const preview=await loadPreview(url.trim());
      if(!preview.text && !preview.thumbnails.length) throw Error("Пост пуст.");
      setChecked(url.trim());
      notify("Пост доступен · "+preview.thumbnails.length+" фото");
    }catch(error){
      notify(error instanceof Error?error.message:"Ошибка проверки.", "danger");
    }finally{setChecking(false);}
  }
  return <Dialog title={post?"Изменить расписание":"Добавить пост"} busy={busy||checking} onCancel={close}>
    <Stack>
      <Input label="Ссылка на пост в MAX" value={url} disabled={checking} onChange={value=>{setUrl(value);setChecked("");}}/>
      <Button loading={checking} disabled={!url.trim()} onClick={check}>Проверить в MAX</Button>
      <Switch checked={daily} onChange={setDaily}>Каждый день</Switch>
      <small>Время по Новосибирску (UTC+7)</small>
      {times.map((at,i)=><Row key={i}>
        <DateTimePicker label={daily?"Время":"Дата и время"} kind={daily?"time":"datetime"}
          min={daily?undefined:min} value={daily?minuteOf(at):at}
          onChange={(value:number)=>setTimes(times.map((item,index)=>index===i?(daily?moment(dayOf(now),value):value):item))}/>
        {times.length>1 && <Button size="sm" aria-label={"Убрать время "+(i+1)}
          onClick={()=>setTimes(times.filter((_,index)=>index!==i))}>Убрать</Button>}
      </Row>)}
      {!post && <Button onClick={()=>setTimes([...times,times.at(-1)!+3600000])}>Добавить время</Button>}
      {invalid && <small role="alert">Укажите разные будущие даты и время.</small>}
      <Row>
        <Button disabled={checking||busy} onClick={close}>Отмена</Button>
        <Button variant="primary" loading={busy} disabled={disabled||checking||!checked||invalid}
          onClick={()=>save({url:checked,daily,times:planned})}>Сохранить</Button>
      </Row>
    </Stack>
  </Dialog>;
}
