import { randomUUID } from "node:crypto";
import { validateSchedule } from "../db/catalog.ts";
import type { Catalog, ChatEdit, Destination, Schedule } from "./admin-model.ts";
import { maxUrl } from "../max/chat-rules.ts";
import { assertWritableChat } from "../max/read-only-sources.ts";

export function setDailyPlacement(config:Catalog, chat:Destination, window:Schedule & {perCampaign?:boolean}, ids:number[]){
  const {start,end}=window;
  if(start===undefined || end===undefined || start===end)
    throw Error("Укажите время отправки в чат.");
  validateSchedule({start,end});
  if(!Array.isArray(ids) || !ids.length || ids.some(id=>!config.campaigns.some(c=>c.id===id && c.status==="active")))
    throw Error("Выберите активную рассылку.");
  const perCampaign=window.perCampaign??chat.dailyWindow?.perCampaign;
  if(perCampaign!==undefined && typeof perCampaign!=="boolean") throw Error("Проверьте лимит отправки.");
  chat.dailyWindow={start,end,...(perCampaign?{perCampaign}: {})};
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
