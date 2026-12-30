import type { Page } from "playwright";
import { tripDeadline } from "../passenger/passenger.ts";
import { catalog } from "../db/catalog.ts";
import { autoProgress, autoTiming, accountInterval, interval, kindLabels, type AutoAttempt, type Autopost } from "./autopost-model.ts";
import { logEvent } from "../events/event-store.ts";
import { errorLabel } from "../events/event-model.ts";
import { formatTime } from "../scheduler/scheduler.ts";
import { withAutopostLock, autoHistory, finishAuto, reserveAuto, cancelPreparation, recordAttempt, reviewDue, type StoredEntry } from "./autopost-store.ts";
import { LoadingTimeout } from "../max/max-ready.ts";
import { errors } from "playwright";
import { targetPage } from "./autopost-target.ts";
import { discardOwnDraft, waitForClearEditor, isDraftError, editorIsClear } from "./draft-recovery.ts";
import { chooseMaterial, prepareAuto } from "./autopost-max.ts";
import { deliver } from "./delivery.ts";
import { reviewPost } from "./review.ts";
import { pauseRequested } from "../pause.ts";
import type { State } from "../scheduler/scheduler.ts";

export function createAutopost(page:Page,state:State,account:string,
  save:(state:State)=>Promise<void>,check:(page:Page)=>Promise<void>){
  let revision=-1;
  let entries:StoredEntry[]=[];
  let waiting="";
  let recovery: {activity:State["autopost"]; clear:boolean}|undefined;
  return async (config:Autopost,now:number,currentRevision:number)=>{
    const dual=state.dual!;
    const destination={scope:"auto" as const,chatId:config.target.id,chatName:config.target.name};
    const wait=async(message:string)=>{
      if(waiting===message) return;
      waiting=message;
      await logEvent({...destination,level:"info",stage:"Расписание",message});
    };
    if(revision!==currentRevision){
      entries=await autoHistory(config);
      revision=currentRevision;
      const latest=entries.find(e=>e.state==="confirmed");
      if(latest) dual.nextAt=Math.max(dual.nextAt,latest.at+accountInterval);
    }
    const activity=state.autopost;
    const progress=autoProgress(entries, config.cycle.length, config.periodHours);
    const pending=entries.find(entry=>entry.state==="pending");
    if(pending){
      if(now<reviewDue(pending)) return false;
      await withAutopostLock(async()=>{
        const current=(await autoHistory(config)).find(entry=>entry.id===pending.id && entry.state==="pending");
        if(current && now>=reviewDue(current) && !await pauseRequested("all") && (await catalog())?.autopost?.status==="active"){
          await reviewPost(page.context(),config,current,account);
          state.autopost={revision,busy:false};
          await save(state);
        }
        entries=await autoHistory(config);
      });
      return false;
    }
    const retryAt=activity?.revision===revision ? activity.retryAt??0 : 0;
    if(activity && now<retryAt && isDraftError(activity.error)){
      if(recovery?.activity!==activity){
        const watch={activity,clear:false};
        recovery=watch;
        void waitForClearEditor(page.context(),config.target.id,retryAt-now)
          .then(clear=>{watch.clear=clear;}).catch(()=>{watch.clear=false;});
      }
      if(recovery.clear){
        recovery=undefined;
        state.autopost={revision,busy:false,retryAt};
        await save(state);
        await logEvent({...destination,level:"info",stage:"Проверка редактора",
          message:"Черновик отсутствует",detail:"Следующая попытка "+formatTime(retryAt)});
      }
    }
    progress.nextAt=Math.max(progress.nextAt,retryAt);
    const timing=autoTiming(config,progress,now,dual.nextAt);
    if(timing.reserved){
      await wait("Зарезервировано время для поста по расписанию");
      return true;
    }
    if(!timing.due || ((timing.kind==="banner" || timing.kind==="scheduled") && now<retryAt)){
      const next=Math.max(timing.nextAt,retryAt);
      await wait(Number.isFinite(next)?"Следующая попытка "+formatTime(next):"Цикл вне расписания");
      return false;
    }
    waiting="";
    return withAutopostLock(async()=>{
      if((await catalog())?.revision!==currentRevision){
        await logEvent({...destination,level:"info",stage:"Проверка настроек",message:"Настройки изменились до начала попытки"});
        return false;
      }
      const fixed=timing.kind==="greeting" || timing.kind==="banner" || timing.kind==="scheduled";
      const checks:string[]=[];
      const attempt: AutoAttempt = {at:Date.now(),slot:fixed?null:progress.slot,kind:timing.kind,
        plannedKind:timing.kind,cycleSize:config.cycle.length,checks,result:"skipped"};
      let stage = "Проверка доступа к MAX";
      let entryId:number|undefined;
      let errorReason:string|undefined;
      let linkMissing=false;
      const position=fixed?kindLabels[timing.kind]:"Позиция "+(progress.slot+1)+" из "+config.cycle.length+" · "+kindLabels[timing.kind];
      await logEvent({...destination,level:"info",stage:"Начало попытки",message:position,
        detail:"План · "+formatTime(timing.plannedAt)+" · Версия настроек "+revision});
      state.autopost={busy:true,revision};
      await save(state);
      try {
        await check(page);
        const context=page.context();
        stage = "Поиск материала";
        const post=await chooseMaterial(context,config,timing.kind,entries,account,true,timing.scheduled,checks);
        if(!post) throw Error("Нет новых объявлений, картинок и ссылок.");
        attempt.kind = post.kind;
        await logEvent({...destination,level:"info",stage:"Выбор материала",
          message:post.kind===timing.kind?"Материал выбран":"Выбран запасной материал",
          detail:position+" · Отправка · "+kindLabels[post.kind]+" · Вложений "+post.images.length+
            " · "+post.source+" · Версия настроек "+revision});
        stage = "Открытие канала";
        const target=await targetPage(context,config,account,true);
        await check(target);
        const current=autoTiming(config,progress,Date.now(),dual.nextAt);
        if(await pauseRequested("all") || (await catalog())?.revision!==revision ||
          !current.due || current.kind!==timing.kind || current.scheduled?.at!==timing.scheduled?.at){
          state.autopost={revision,busy:false};
          attempt.reason="Пауза, изменение настроек или времени публикации.";
          return true;
        }
        stage = "Запись в журнал";
        let empty=false;
        const {id,postUrl}=await deliver({
          reserve:async()=>{
            entryId=await reserveAuto(config,{
              kind:post.kind,slot:attempt.slot,plannedAt:timing.plannedAt,plannedKind:timing.kind,checks,
              at:Date.now(),source:post.source,sourceUrl:post.sourceUrl,fingerprint:post.fingerprint,content:post.message.text,
              photoCount:post.images.length,trip:post.trip
            });
            return entryId;
          },
          prepare:async()=>{
            stage = "Подготовка черновика";
            empty=await editorIsClear(context,config.target.id);
            const ready=await prepareAuto(target,config,post,entryId!);
            const latest=await catalog();
            const at=Date.now();
            const allowed=autoTiming(config,progress,at,dual.nextAt);
            if(latest?.revision!==revision || await pauseRequested("all") ||
                !allowed.due || allowed.kind!==timing.kind || allowed.scheduled?.at!==timing.scheduled?.at ||
                (post.trip && tripDeadline(post.trip)<=at))
              throw Error("Проверьте черновик. Время публикации или настройки изменились.");
            dual.nextAt=at+accountInterval;
            await save(state);
            return beforeClick=>ready(()=>{
              stage = "Подтверждение отправки";
              return beforeClick();
            });
          },
          cancel: async id=>{
            await cancelPreparation(config,id);
            if(empty && await discardOwnDraft(target,config.target.id,post).catch(()=>false)){
              await logEvent({...destination,level:"info",stage:"Подготовка черновика",
                message:"Планировщик убрал свой черновик до отправки"});
            }
          },
        });
        await finishAuto(config,id,"confirmed",postUrl);
        linkMissing=!postUrl;
        dual.nextAt=Date.now()+accountInterval;
        entries=await autoHistory(config);
        state.autopost={revision,busy:false};
        attempt.result="confirmed";
      } catch(error) {
        errorReason=errorLabel(error);
        entries=await autoHistory(config);
        const reserved=entries.some(entry=>entry.state==="pending");
        const loading=error instanceof LoadingTimeout || error instanceof errors.TimeoutError;
        const reason=error instanceof Error && /^[А-ЯЁ]/.test(error.message)
          ? error.message : stage + (loading ? " · Истекло время ожидания MAX." : " · Не удалось завершить операцию.");
        const retryAt=reserved ? undefined : Date.now()+(loading ? 10000 : interval);
        state.autopost={revision,busy:false,error:reason,retryAt};
        Object.assign(attempt,{result:reserved?"pending":"failed",reason,retryAt});
      } finally {
        const details=[position,"Материал · "+kindLabels[attempt.kind],"Версия настроек "+revision];
        if(entryId!==undefined) details.push("Публикация №"+entryId);
        if(attempt.retryAt) details.push("Повтор "+formatTime(attempt.retryAt));
        if(linkMissing) details.push("Ссылка на пост недоступна");
        const result={confirmed:"MAX подтвердил публикацию",failed:"Ошибка подготовки",pending:"Начата автоматическая сверка",skipped:"Попытка отменена"};
        await logEvent({...destination,level:attempt.result==="failed"||attempt.result==="pending"?"error":linkMissing?"warning":"info",
          stage,message:result[attempt.result],detail:[errorReason??attempt.reason,...details].filter(Boolean).join(" · ")});
        await save(state);
        await recordAttempt(config,attempt).catch(()=>logEvent({...destination,level:"error",stage:"Журнал",message:"Не удалось сохранить попытку автопостинга"}));
      }
      return true;
    });
  };
}
