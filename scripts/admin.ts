import { randomUUID } from "node:crypto";
import { catalog, db, saveCampaign, deleteArchivedCampaign, material, saveCatalog, validateCampaign, validateSchedule, workspace } from "./catalog.ts";
import { nextCampaignId } from "./admin-model.ts";
import type { Catalog, ChatEdit, Destination, Mailing, Schedule } from "./admin-model.ts";
import { inspectAutoInput, inspectTarget, postKey, previewAuto, previewLink } from "./autopost-max.ts";
import { autoHistory, finishAuto, withAutopostLock } from "./autopost-store.ts";
import { pauseRequested } from "./pause.ts";
import { maxPostsPerCycle, validatePeriodHours, type Autopost } from "./autopost-model.ts";
import { maxUrl, verify } from "./verify.ts";
import { assertWritableChat } from "./read-only-sources.ts";
import { eventPage, logEvent } from "./event-store.ts";
import { errorLabel, type LogEvent, type LogFilter } from "./event-model.ts";


type Operation={
  filter?:LogFilter;
  revision:number;
  action:string;
  campaign:Mailing;
  chat:ChatEdit & Partial<Pick<Destination,"approved"|"check">>;
  image?:string|null;
  schedule?:Schedule;
  cycle?:Autopost["cycle"];
  periodHours?:number;
  sources?:Array<string | Autopost["sources"][number]>;
  links?:string[];
  url?:string;
  entryId?:number;
};
const commands:Record<string,string>={
  autopostSettings:"Настройки автопостинга сохранены",autopostStart:"Автопостинг включён",
  autopostPause:"Автопостинг на паузе",autopostPreview:"Предпросмотр готов",
  autopostCheck:"Доступ к каналу подтверждён",autopostInspectLink:"Ссылка проверена",
  autopostInspectSource:"Источник проверен",autopostConfirm:"Публикация подтверждена вручную",
  autopostCancel:"Публикация отменена вручную",campaign:"Рассылка сохранена",
  activate:"Рассылка запущена",restore:"Рассылка возвращена в черновики",
  archive:"Рассылка перенесена в архив",deleteCampaign:"Рассылка удалена",
  chat:"Чат сохранён",verify:"Проверка чата завершена",approve:"Разрешение подтверждено вручную",
  toggle:"Изменена доступность чата",archiveChat:"Изменён статус чата в архиве",
  dailyPlacement:"Настроена одна публикация за 24 часа",
};

export async function apply(op:Operation){
  if(op.action==="eventLog") return eventPage(op.filter!);
  if(op.action==="autopostLinkPreview"){
    if(typeof op.url!=="string") throw Error("Укажите ссылку MAX.");
    return previewLink(op.url);
  }
  const command=Object.hasOwn(commands,op.action)?commands[op.action]:"Неизвестная команда";
  const context:Pick<LogEvent,"scope"|"stage"|"chatId"|"campaign">={
    scope:op.action?.startsWith("autopost")?"auto":"mailing",stage:"Управление",
    campaign:Number.isSafeInteger(op.campaign?.id)&&op.campaign.id>0?op.campaign.id:undefined,
    chatId:typeof op.chat?.id==="string"&&/^\/-\d+$/.test(op.chat.id)?op.chat.id:undefined,
  };
  try{
    const result=await (["autopostSettings","autopostStart","autopostPreview","autopostCheck"].includes(op.action)
      ? withAutopostLock(()=>applyOperation(op)) : applyOperation(op));
    const detail=op.action==="verify"?op.chat.check?.reason:
      Number.isSafeInteger(op.entryId)?"Публикация №"+op.entryId:undefined;
    await logEvent({...context,level:op.action==="verify"&&!op.chat.approved?"warning":"info",message:command,detail});
    return op.action==="chat"?{check:{status:op.chat.check?.status}}:result;
  }catch(error){
    await logEvent({...context,level:"error",message:errorLabel(error),detail:command});
    throw error;
  }
}

function setDailyPlacement(config:Catalog, chat:Destination, window:Schedule, ids:number[]){
  const {start,end}=window;
  if(start===undefined || end===undefined || start===end)
    throw Error("Укажите время отправки в чат.");
  validateSchedule({start,end});
  if(!Array.isArray(ids) || !ids.length || ids.some(id=>!config.campaigns.some(c=>c.id===id && c.status==="active")))
    throw Error("Выберите активную рассылку.");
  chat.dailyWindow={start,end};
  for(const campaign of config.campaigns){
    if(campaign.status!=="active") continue;
    if(ids.includes(campaign.id)){
      if(!campaign.targets.includes(chat.id)) campaign.targets.push(chat.id);
    }else{
      campaign.targets=campaign.targets.filter(id=>id!==chat.id);
      campaign.muted=campaign.muted.filter(id=>id!==chat.id);
    }
  }
}

export function editChat(config:Catalog,data:ChatEdit){
  const old=config.chats.find(c=>c.id===data.id);
  if(data.id&&!old) throw Error("Чат не найден");
  const name=data.name.trim();
  if(!name||name.length>150||data.url.length>1000) throw Error("Проверьте название и ссылку");
  const url=maxUrl(data.url);
  if(config.chats.some(c=>c!==old&&c.url===url)) throw Error("Ссылка уже добавлена");
  if(old&&old.id.startsWith("/-")&&old.url!==url&&url!=="https://web.max.ru"+old.id)
    throw Error("Для другой ссылки добавьте новый чат");
  assertWritableChat(name,old?.id);
  const item:Destination=old && name===old.name && url===old.url ? {...old} : {
    id:old?.id??randomUUID(),name,url,approved:false,archived:false,disabled:old?.disabled??false,
    dailyWindow:old?.dailyWindow,
    check:{at:0,description:"",pins:[],status:"unknown",reason:"Проверьте чат в MAX",incomplete:true},
  };
  if(data.dailyWindow===null) delete item.dailyWindow;
  if(data.dailyWindow) setDailyPlacement(config,item,data.dailyWindow,data.campaignIds??[]);
  if(old) config.chats[config.chats.indexOf(old)]=item;
  else config.chats.push(item);
  return item;
}

async function applyOperation(op:Operation){
  const config=await catalog();
  if(!config||op.revision!==config.revision) throw Error("Обновите страницу. Настройки изменились.");
  if(op.action.startsWith("autopost")){
    const auto=config.autopost;
    if(!auto) throw Error("Автопостинг недоступен.");
    if(op.action==="autopostInspectLink" || op.action==="autopostInspectSource"){
      if(typeof op.url!=="string") throw Error("Укажите ссылку MAX.");
      return inspectAutoInput(op.action==="autopostInspectLink"?"link":"source",op.url,config.account);
    }
    if(op.action==="autopostPreview"){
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
            !source.name.trim() || source.paused!==undefined && typeof source.paused!=="boolean" ||
            source.limit!==undefined && (!Number.isInteger(source.limit)||source.limit<1||source.limit>100))
          throw Error("Проверьте адрес, название и глубину поиска источника.");
        return {id:source.id,name:source.name.trim(),paused:!!source.paused,limit:source.limit??25};
      });
      if(new Set(sources.map(s=>s.id)).size!==sources.length) throw Error("Источник уже есть в списке.");
      const links=op.links??auto.links;
      if(!Array.isArray(links) || new Set(links.map(postKey)).size!==links.length || links.includes(auto.greeting) || links.some(url=>url===auto.banner))
        throw Error("Уберите повторные ссылки и ссылки на ежедневные посты.");
      const removed=auto.links.filter(url=>!links.includes(url));
      auto.sources=sources;
      auto.links=links;
      auto.cycle=op.cycle;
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
          await client.query("DELETE FROM max26_post_preview WHERE workspace=$1 AND url=ANY($2::text[])",[workspace,removed]);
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
    }else throw Error("Недоступная команда.");
  }else if(op.action==="campaign"){
    const data=op.campaign;
    const old=config.campaigns.find(c=>c.id===data.id);
    if(!old&&data.id!==0) throw Error("Рассылка не найдена");
    const id=old?.id??nextCampaignId(config);
    const item:Mailing={id,name:data.name.trim(),text:data.text,min:data.min,max:data.max,
      start:data.start,end:data.end,startsAt:data.startsAt,endsAt:data.endsAt,
      targets:data.targets,muted:data.muted,status:old?.status??"draft",version:""};
    if(op.image===null) item.status="draft";
    validateCampaign(item,config);
    if(config.campaigns.some(c=>c.id!==id&&c.status!=="archived"&&c.name.toLowerCase()===item.name.toLowerCase()))
      throw Error("Название уже используется");
    await saveCampaign(config,item,old,op.image);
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

if(import.meta.main) try{
  if(process.argv[2]==="image"){
    const post=await material(process.argv[3]);
    process.stdout.write(post.image);
  }else{
    const chunks:Buffer[]=[];
    for await(const chunk of process.stdin) chunks.push(chunk);
    const preview=await apply(JSON.parse(Buffer.concat(chunks).toString("utf8")));
    console.log(JSON.stringify({ok:true,preview}));
  }
}catch(error){
  if(process.argv[2]==="image"){process.exitCode=1;}
  else{
  const message=error instanceof Error?error.message:"";
  console.log(JSON.stringify({error:message.startsWith("READ_ONLY")?"Источник доступен только для чтения":
    /^[А-ЯЁ]/.test(message)?message:"Проверьте данные и подключение к MAX"}));
  }
}finally{
  await db.end();
}
