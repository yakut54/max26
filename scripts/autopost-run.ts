import type { Page } from "playwright";
import { catalog } from "./catalog.ts";
import { autoProgress, autoTiming, accountInterval, interval, type AutoAttempt, type Autopost } from "./autopost-model.ts";
import { withAutopostLock, autoHistory, finishAuto, reserveAuto, recordAttempt, type StoredEntry } from "./autopost-store.ts";
import { LoadingTimeout } from "./max-ready.ts";
import { errors } from "playwright";
import { targetPage, chooseMaterial, prepareAuto } from "./autopost-max.ts";
import { pauseRequested } from "./pause.ts";
import type { State } from "./scheduler.ts";

export function createAutopost(page:Page,state:State,account:string,
  save:(state:State)=>Promise<void>,check:(page:Page)=>Promise<void>){
  let revision=-1;
  let entries:StoredEntry[]=[];
  return async (config:Autopost,now:number,currentRevision:number)=>{
    const dual=state.dual!;
    if(revision!==currentRevision){
      entries=await autoHistory(config);
      revision=currentRevision;
      const latest=entries.find(e=>e.state==="confirmed");
      if(latest) dual.nextAt=Math.max(dual.nextAt,latest.at+accountInterval);
    }
    const activity=state.autopost;
    const progress=autoProgress(entries, config.cycle.length);
    if(progress.pending) return false;
    const retryAt=activity?.revision===revision ? activity.retryAt??0 : 0;
    progress.nextAt=Math.max(progress.nextAt,retryAt);
    const timing=autoTiming(config,progress,now,dual.nextAt);
    if(timing.reserved) return true;
    if(!timing.due || (timing.kind==="banner" && now<retryAt)) return false;
    return withAutopostLock(async()=>{
      if((await catalog())?.revision!==currentRevision) return false;
      const fixed=timing.kind==="greeting" || timing.kind==="banner";
      const attempt: AutoAttempt = {at:Date.now(), slot:fixed?null:progress.slot, kind:timing.kind, result:"skipped"};
      let stage = "Проверка доступа к MAX";
      let reserved = false;
      state.autopost={busy:true,revision};
      await save(state);
      try {
        await check(page);
        const context=page.context();
        stage = "Поиск материала";
        const post=await chooseMaterial(context,config,timing.kind,entries,account);
        if(!post) throw Error("Нет новых объявлений, картинок и ссылок.");
        attempt.kind = post.kind;
        stage = "Открытие канала";
        const target=await targetPage(context,config,account,true);
        await check(target);
        if(await pauseRequested("all") || (await catalog())?.revision!==revision ||
          autoTiming(config,progress,Date.now(),dual.nextAt).kind!==timing.kind){
          state.autopost={revision,busy:false};
          attempt.reason="Пауза, изменение настроек или времени публикации.";
          return true;
        }
        stage = "Подготовка черновика";
        const ready=await prepareAuto(target,config,post);
        const latest=await catalog();
        const at=Date.now();
        const allowed=autoTiming(config,progress,at,dual.nextAt);
        if(latest?.revision!==revision || await pauseRequested("all") ||
            !allowed.due || allowed.kind!==timing.kind || (post.trip && post.trip.start<=at))
          throw Error("Проверьте черновик. Время публикации или настройки изменились.");
        stage = "Запись в журнал";
        const id=await reserveAuto(config,{
          kind:post.kind,slot:attempt.slot,plannedAt:timing.kind==="greeting"?timing.greeting:timing.kind==="banner"?timing.banner:timing.nextAt,
          at,source:post.source,sourceUrl:post.sourceUrl,fingerprint:post.fingerprint,content:post.message.text,
          photoCount:post.images.length,trip:post.trip
        });
        reserved = true;
        stage = "Подтверждение отправки";
        // Once the click is possible, assume it may have succeeded until MAX confirms it.
        dual.nextAt=at+accountInterval;
        await save(state);
        const postUrl=await ready();
        await finishAuto(config,id,"confirmed",postUrl);
        dual.nextAt=Date.now()+accountInterval;
        entries=await autoHistory(config);
        state.autopost={revision,busy:false};
        attempt.result="confirmed";
      } catch(error) {
        entries=await autoHistory(config);
        const loading=error instanceof LoadingTimeout || error instanceof errors.TimeoutError;
        const reason=error instanceof Error && /^[А-ЯЁ]/.test(error.message)
          ? error.message : stage + (loading ? " · Истекло время ожидания MAX." : " · Не удалось завершить операцию.");
        const retryAt=reserved ? undefined : Date.now()+(loading ? 10000 : interval);
        state.autopost={revision,busy:false,error:reason,retryAt};
        Object.assign(attempt,{result:reserved?"pending":"failed",reason,retryAt});
      } finally {
        await save(state);
        await recordAttempt(config,attempt).catch(()=>console.error("Не удалось записать попытку автопостинга."));
      }
      return true;
    });
  };
}
