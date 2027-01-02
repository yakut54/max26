import { useState } from "react";
import { Banner, Countdown } from "../../ui/index.ts";
import { autoTiming, dayStart, kindLabels } from "../../../../scripts/autopost/autopost-model.ts";
import { scheduleLabel, scheduleState } from "../../../../scripts/admin/admin-model.ts";
import { stamp } from "../../lib/format.ts";
import { PublicationCard, PublicationControl, PublicationStartDialog } from "../shared/PublicationCard.tsx";
import { publicationNotice } from "../shared/control.ts";
import { useAdmin } from "../shared/Admin.tsx";
import type { Report } from "../shared/report.ts";

export type Props = { report: Report; now:number; online:boolean };

export function materialCount(used:number,total:number) {
  return "Сегодня использовано "+used+" из "+total+" · Осталось "+(total-used);
}

export function AutopostCard({report,now,online,locked}:Props & {locked?:boolean}) {
  const config=report.config!;
  const item=config.autopost!;
  const {progress,entries,busy}=report.auto!;
  const admin=useAdmin(config);
  const [confirm,setConfirm]=useState(false);
  const active=item.status==="active";
  const paused=locked || report.pauseAll || report.dual?.pausedAt!=null;
  const stopped=!online || !report.workerOnline || report.run?.status!=="running";
  const timing=autoTiming(item,progress,now,report.nextAt);
  const waiting=progress.waitingForListing && timing.kind==="listing";
  const today=entries.filter(e=>e.state==="confirmed"&&dayStart(e.at)===dayStart(now));
  const status=busy?"Готовим пост":progress.pending && active?"Сверяем в MAX":item.status==="draft"?"Черновик":
    !active?"На паузе":paused?(report.dual?.pausedAt!=null?"На общей паузе":"Останавливается…"):stopped?"Планировщик остановлен":
    report.workerFailure?"Восстановление":progress.error?"Ошибка подготовки":timing.reserved?"Ждём пост по расписанию":
    !scheduleState(item,now).open?"Вне расписания цикла":waiting?"Ждём новое объявление":timing.nextAt>now?"Ожидает отправки":"Работает";
  const enabled=active&&!paused&&!stopped&&!progress.pending&&!report.workerFailure;
  const draft=item.status==="draft";
  const start=async()=>{
    const saved=await admin.execute("autopostStart",{},publicationNotice("Автопостинг",draft?"start":"resume"));
    setConfirm(false);
    return saved;
  };
  function changeStatus() {
    if(active) void admin.execute("autopostPause",{},publicationNotice("Автопостинг","pause"));
    else if(draft) setConfirm(true);
    else void start();
  }
  return <PublicationCard title="Автопостинг" subtitle={item.target.name} initial="А"
    status={status} tone={progress.pending?"warning":item.status==="paused"||active&&paused?"warning":progress.error?"danger":
      active&&report.workerFailure?"warning":enabled&&(busy||timing.nextAt<=now)?"success":"neutral"}
    metrics={[{label:"Постов сегодня",value:today.length},{label:"Следующая позиция",value:(progress.slot+1)+" из "+item.cycle.length}]}
    progress={{label:"Цикл публикаций",value:progress.slot,max:item.cycle.length}}
    timer={enabled && Number.isFinite(timing.nextAt) ? {
      label:waiting?"До повторного поиска":progress.error?"До повторной попытки":"До следующей попытки",
      value:<span role="timer" aria-label="Автопостинг · До следующей попытки">
        <Countdown deadline={timing.nextAt} now={now} zero="Сейчас"/>
      </span>,
      note:stamp(timing.nextAt)+" · Новосибирск"
    } : undefined}
    detail={{label:enabled?"Следующий пост":"Расписание цикла",
      value:enabled?kindLabels[timing.kind]:scheduleLabel(item),
      note:enabled?"Цикл · "+scheduleLabel(item)+" по Новосибирску":undefined}}
    control={<PublicationControl title="Автопостинг" action={active?"pause":draft?"start":"resume"}
      loading={admin.busy} disabled={!online||paused||(!active&&(stopped||!!progress.pending||!item.checkedAt))}
      onClick={changeStatus}/>}>
    {item.greeting && item.banner && <small>Ежедневные посты · 08:02 и 14:02 по Новосибирску</small>}
    {progress.error && <Banner tone="warning">{progress.error}</Banner>}
    {progress.pending && !busy && active && <Banner tone="warning">
      Планировщик проверяет публикацию №{progress.pending.id} в MAX.
      {progress.pending.reviewAt && " Следующая проверка · "+stamp(progress.pending.reviewAt)+" · Новосибирск."}
    </Banner>}
    {!item.checkedAt && <small>Перед запуском проверьте канал в MAX.</small>}
    {confirm && <PublicationStartDialog title="Запустить автопостинг?" recipient={"Канал — "+item.target.name}
      schedule={scheduleLabel(item)} onConfirm={start} onCancel={()=>setConfirm(false)}>
      {item.greeting && item.banner && <p>Приветствие в 08:02 и рекламный баннер в 14:02 выходят вне расписания цикла.</p>}
    </PublicationStartDialog>}
  </PublicationCard>;
}
