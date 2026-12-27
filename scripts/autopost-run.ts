import type { Page } from "playwright";
import { catalog } from "./catalog.ts";
import { autoProgress, autoTiming, accountInterval, interval, type Autopost } from "./autopost-model.ts";
import { withAutopostLock, autoHistory, finishAuto, reserveAuto, type StoredEntry } from "./autopost-store.ts";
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
    if(activity?.revision===revision) progress.nextAt=Math.max(progress.nextAt,activity.retryAt??0);
    const timing=autoTiming(config,progress,now,dual.nextAt);
    if(timing.reserved) return true;
    if(!timing.due) return false;
    return withAutopostLock(async()=>{
      if((await catalog())?.revision!==currentRevision) return false;
      const greeting=timing.kind==="greeting";
      state.autopost={busy:true,revision};
      await save(state);
      try {
        await check(page);
        const context=page.context();
        const post=await chooseMaterial(context,config,timing.kind,entries,account);
        if(!post) throw Error("Нет новых объявлений, картинок и ссылок.");
        const target=await targetPage(context,config,account,true);
        await check(target);
        if(await pauseRequested("all") || (await catalog())?.revision!==revision ||
          autoTiming(config,progress,Date.now(),dual.nextAt).kind!==timing.kind){
          state.autopost={revision,busy:false};
          await save(state);
          return true;
        }
        const ready=await prepareAuto(target,config,post);
        const latest=await catalog();
        const at=Date.now();
        const allowed=autoTiming(config,progress,at,dual.nextAt);
        if(latest?.revision!==revision || await pauseRequested("all") ||
            !allowed.due || allowed.kind!==timing.kind || (post.trip && post.trip.start<=at))
          throw Error("Проверьте черновик. Время публикации или настройки изменились.");
        const id=await reserveAuto(config,{
          kind:post.kind,slot:greeting?null:progress.slot,plannedAt:greeting?timing.greeting:timing.nextAt,
          at,source:post.source,sourceUrl:post.sourceUrl,fingerprint:post.fingerprint,content:post.message.text,
          photoCount:post.images.length,trip:post.trip
        });
        // Once the click is possible, assume it may have succeeded until MAX confirms it.
        dual.nextAt=at+accountInterval;
        await save(state);
        const postUrl=await ready();
        await finishAuto(config,id,"confirmed",postUrl);
        dual.nextAt=Date.now()+accountInterval;
        entries=await autoHistory(config);
        state.autopost={revision,busy:false};
      } catch(error) {
        entries=await autoHistory(config);
        const reason=error instanceof Error && /^[А-ЯЁ]/.test(error.message)
          ? error.message : "Проверьте доступ к MAX и содержимое публикации.";
        state.autopost={revision,busy:false,error:reason,retryAt:Date.now()+interval};
      }
      await save(state);
      return true;
    });
  };
}
