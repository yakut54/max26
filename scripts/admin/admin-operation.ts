import { paidCopy, savePaidSchedule } from "../autopost/paid-material.ts";
import type { Material } from "../autopost/autopost-max.ts";
import { catalog, db, saveCampaign, deleteArchivedCampaign, saveCatalog, validateCampaign, validateSchedule } from "../db/catalog.ts";
import { currentWorkspace, LEGACY_WORKSPACE } from "../db/workspace.ts";
import { defaultWindow, nextCampaignId } from "./admin-model.ts";
import type { Mailing } from "./admin-model.ts";
import { inspectAutoInput, previewAuto } from "../autopost/autopost-inspect.ts";
import { inspectTarget } from "../autopost/autopost-target.ts";
import { postKey } from "../autopost/autopost-post.ts";
import { autoHistory, finishAuto } from "../autopost/autopost-store.ts";
import { pauseRequested } from "../pause.ts";
import { maxPostsPerCycle, validatePeriodHours } from "../autopost/autopost-model.ts";
import { changeScheduledPosts } from "./scheduled-posts.ts";
import { verify } from "../max/verify.ts";
import { assertWritableChat } from "../max/read-only-sources.ts";
import { type Operation } from "../admin.ts";
import { setDailyPlacement, editChat } from "./chat-edit.ts";

export async function applyOperation(op:Operation){
  const config=await catalog();
  if(!config||op.revision!==config.revision) throw Error("Обновите страницу. Настройки изменились.");
  if(op.action.startsWith("autopost")){
    const auto=config.autopost;
    if(op.action==="autopostTarget"){
      if(auto || currentWorkspace()===LEGACY_WORKSPACE) throw Error("Канал уже настроен.");
      if(typeof op.url!=="string") throw Error("Укажите адрес канала в MAX.");
      const target=await inspectAutoInput("source",op.url,config.account);
      if(!("id" in target) || !target.id || !target.name) throw Error("Проверьте канал в MAX.");
      config.autopost={target:{id:target.id,name:target.name},sources:[],links:[],greeting:"",
        cycle:["listing"],periodHours:1,status:"draft",...defaultWindow};
      await inspectTarget(config.autopost,config.account);
      config.autopost.checkedAt=Date.now();
      await saveCatalog(config);
      return;
    }
    if(!auto) throw Error("Автопостинг недоступен.");
    if(op.action==="autopostInspectLink" || op.action==="autopostInspectSource"){
      if(typeof op.url!=="string") throw Error("Укажите ссылку MAX.");
      return inspectAutoInput(op.action==="autopostInspectLink"?"link":"source",op.url,config.account);
    }
    if(op.action==="autopostSchedule" || op.action==="autopostRemoveSchedule"){
      if((await autoHistory(auto)).some(e=>e.state==="pending")) throw Error("Сначала сверьте последнюю публикацию.");
      changeScheduledPosts(auto,op,Date.now());
      let material: Material | undefined;
      if (op.action === "autopostSchedule" && op.url && !await paidCopy(auto.target.id,op.url)) {
        await inspectAutoInput("link",op.url,config.account,post => { material = post; });
        if (!material) throw Error("Не удалось сохранить платный пост.");
      }
      return savePaidSchedule(config,material);
    }else if(op.action==="autopostPreview"){
      if(auto.status==="active") throw Error("Приостановите автопостинг перед проверкой.");
      return previewAuto(auto,config.account);
    }else if(op.action==="autopostSettings"){
      if((await autoHistory(auto)).some(e=>e.state==="pending")) throw Error("Сначала сверьте последнюю публикацию.");
      const schedule=op.schedule;
      if(!schedule || !Array.isArray(op.cycle) || op.cycle.length<1 || op.cycle.length>maxPostsPerCycle ||
        op.cycle.some(kind=>!["listing","image","link"].includes(kind)))
        throw Error("Проверьте расписание и порядок публикаций.");
      validateSchedule(schedule);
      if(!Array.isArray(op.sources)) throw Error("Проверьте список источников.");
      const sources = op.sources.map(value => {
        const source = typeof value==="string" ? auto.sources.find(item=>item.id===value) : value;
        if (!source || !/^\/-\d+$/.test(source.id) || source.id===auto.target.id || typeof source.name!=="string" ||
            !source.name.trim() || source.paused!==undefined && typeof source.paused!=="boolean")
          throw Error("Проверьте адрес и название источника.");
        return {id:source.id,name:source.name.trim(),paused:!!source.paused};
      });
      if(new Set(sources.map(s=>s.id)).size!==sources.length) throw Error("Источник уже есть в списке.");
      const links=op.links??auto.links;
      if(!Array.isArray(links) || new Set(links.map(postKey)).size!==links.length || links.includes(auto.greeting) ||
        links.some(url=>url===auto.banner || auto.scheduled?.some(post=>post.url===url)))
        throw Error("Уберите повторные ссылки и ссылки на ежедневные посты.");
      const removed=auto.links.filter(url=>!links.includes(url));
      auto.sources=sources;
      auto.links=links;
      auto.cycle=op.cycle;
      if(op.listingReplacement!==undefined){
        if(op.listingReplacement!==null && op.listingReplacement!=="image" && op.listingReplacement!=="link")
          throw Error("Выберите картинку или перепост для замены объявления.");
        auto.listingReplacement=op.listingReplacement??undefined;
      }
      if(op.periodHours!==undefined) auto.periodHours=validatePeriodHours(op.periodHours);
      auto.start=schedule.start;
      auto.end=schedule.end;
      auto.startsAt=schedule.startsAt;
      auto.endsAt=schedule.endsAt;
      if(removed.length){
        const client=await db.connect();
        try{
          await client.query("BEGIN");
          await saveCatalog(config,client);
          await client.query("DELETE FROM max26_post_preview WHERE workspace=$1 AND url=ANY($2::text[])",[currentWorkspace(),removed]);
          await client.query("COMMIT");
        }catch(error){
          await client.query("ROLLBACK");
          throw error;
        }finally{client.release();}
        return;
      }
    }else if(op.action==="autopostCheck"){
      await inspectTarget(auto,config.account);
      auto.checkedAt=Date.now();
    }else if(op.action==="autopostPause"){
      auto.status="paused";
    }else if(op.action==="autopostStart"){
      if(!auto.checkedAt) throw Error("Сначала проверьте канал в MAX.");
      if(auto.status==="active") throw Error("Автопостинг уже работает.");
      if(await pauseRequested("all")) throw Error("Сначала снимите общую паузу.");
      if((await autoHistory(auto)).some(entry=>entry.state==="pending"))
        throw Error("Сначала сверьте последнюю публикацию.");
      await inspectTarget(auto,config.account);
      auto.status="active";
      auto.activatedAt=Date.now();
    }else if(op.action==="autopostConfirm"||op.action==="autopostCancel"){
      if(auto.status!=="paused"||!Number.isSafeInteger(op.entryId)) throw Error("Приостановите автопостинг.");
      await finishAuto(auto,op.entryId!,op.action==="autopostConfirm"?"confirmed":"cancelled");
      return;
    }else throw Error("Недоступная команда.");
  }else if(op.action==="campaign"){
    const data=op.campaign;
    const old=config.campaigns.find(c=>c.id===data.id);
    if(!old&&data.id!==0) throw Error("Рассылка не найдена");
    const id=old?.id??nextCampaignId(config);
    const item:Mailing={id,name:data.name.trim(),text:data.text,min:data.min,max:data.max,
      start:data.start,end:data.end,startsAt:data.startsAt,endsAt:data.endsAt,
      targets:data.targets,muted:data.muted,status:old?.status??"draft",version:""};
    if(op.image===null || op.banners?.length===0) item.status="draft";
    if(data.bannerMode!==undefined && data.bannerMode!=="random" && data.bannerMode!=="daily")
      throw Error("Выберите способ смены баннеров.");
    item.bannerMode=data.bannerMode ?? old?.bannerMode;
    validateCampaign(item,config);
    if(config.campaigns.some(c=>c.id!==id&&c.status!=="archived"&&c.name.toLowerCase()===item.name.toLowerCase()))
      throw Error("Название уже используется");
    if(op.caption!==undefined&&(!Array.isArray(op.caption)||!op.caption.length||op.caption.some(part=>
      typeof part?.text!=="string"||part.bold!==undefined&&typeof part.bold!=="boolean"||
      part.href!==undefined&&(typeof part.href!=="string"||!/^https?:\/\//i.test(part.href)))))
      throw Error("Проверьте разметку текста.");
    await saveCampaign(config,item,old,op.image,op.caption,op.banners);
    data.id=id;
    return;
  }else if(op.action==="deleteCampaign"){
    await deleteArchivedCampaign(config,op.campaign.id);
    return;
  }else if(["archive","activate","restore"].includes(op.action)){
    const campaign=config.campaigns.find(c=>c.id===op.campaign.id);
    if(!campaign) throw Error("Рассылка не найдена");
    if(op.action==="activate"&&campaign.status!=="draft") throw Error("Сначала восстановите черновик");
    if(op.action==="activate"&&!campaign.version) throw Error("Добавьте баннер перед запуском");
    campaign.status=op.action==="activate"?"active":op.action==="restore"?"draft":"archived";
    validateCampaign(campaign,config);
  }else{
    const data=op.chat;
    const old=config.chats.find(c=>c.id===data.id);
    if(op.action==="chat"){
      op.chat=editChat(config,data);
    }else{
      if(!old) throw Error("Чат не найден");
      if(op.action==="dailyPlacement"){
        const campaign=config.campaigns.find(c=>c.id===op.campaign?.id);
        const schedule=op.schedule;
        if(!campaign || campaign.status!=="active" || old.disabled || old.archived ||
          !old.id.startsWith("/-") || !["ready","review"].includes(old.check.status))
          throw Error("Проверьте чат и активную рассылку.");
        if(!schedule) throw Error("Укажите время отправки в чат.");
        assertWritableChat(old.name,old.id);
        const ids=config.campaigns.filter(c=>c.status==="active"&&c.targets.includes(old.id)).map(c=>c.id);
        setDailyPlacement(config,old,schedule,[...ids,campaign.id]);
        campaign.muted=campaign.muted.filter(id=>id!==old.id);
      }else if(op.action==="verify"){
        const checked=await verify(old,config.account);
        if(config.chats.some(c=>c!==old&&c.id===checked.id)) throw Error("Этот чат уже добавлен под другой ссылкой");
        if(old.id!==checked.id) for(const campaign of config.campaigns){
          const replace=(id:string)=>id===old.id?checked.id:id;
          campaign.targets=campaign.targets.map(replace);
          campaign.muted=campaign.muted.map(replace);
        }
        Object.assign(old,checked);
        op.chat=checked;
      }else if(op.action==="approve"&&old.check.status==="review"&&old.id.startsWith("/-")){
        assertWritableChat(old.name,old.id);
        old.approved=true;
        old.manuallyApproved=true;
      }else if(op.action==="toggle") old.disabled=!old.disabled;
      else if(op.action==="archiveChat"){
        old.archived=!old.archived;
        old.disabled=true;
      }else throw Error("Недоступная команда");
    }
  }
  await saveCatalog(config);
}
