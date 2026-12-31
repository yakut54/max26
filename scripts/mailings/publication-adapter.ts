import { type State, type Chat, type Campaign } from "../scheduler/scheduler.ts";
import { randomInt } from "node:crypto";
import { selectBanner } from "../admin/banners.ts";
import { queue } from "../scheduler/dual.ts";
import { pauseRequested } from "../pause.ts";
import { material } from "../db/catalog.ts";
import { captureLink } from "../post-link.ts";
import { createAutopost } from "../autopost/autopost-run.ts";
import { logEvent } from "../events/event-store.ts";
import { errorLabel } from "../events/event-model.ts";
import { type Editor, type Input } from "./publication-editor.ts";
import { check } from "./publication-guard.ts";
import { prepare } from "./publication-prepare.ts";
import { send } from "./publication-send.ts";
import { type Adapter } from "../scheduler/dual.ts";
import { errors } from "playwright";
import { LoadingTimeout } from "../max/dom-events.ts";
import { reviewRequested } from "./reconcile.ts";

export function createAdapter(editor:Editor, input:Input, save:(state:State)=>Promise<void>):Adapter {
  const {page,state,managed}=editor;
  const adapter={
    log:logEvent,
    review:managed?(chatId:string)=>reviewRequested(page,state,editor.rules,chatId):undefined,
    autopost:managed?createAutopost(page,state,editor.settings().account,save,check):undefined,
    async prepare(chat:Chat,id:Campaign){
      editor.stage="Загрузка материала";
      try{
        if(managed){
          const campaign=editor.settings().campaigns.find(item=>item.id===id);
          if(!campaign) return {reason:"material_unavailable"};
          const q=queue(state.dual!,id);
          const version=selectBanner(campaign,Date.now(),q.nextBanner,q.lastBanner,randomInt);
          if(campaign.bannerMode==="random") q.nextBanner=version;
          const post=await material(version).catch(error=>{
            if(error.message==="Материал не найден") return undefined;
            throw error;
          });
          if(!post) return {reason:"material_unavailable"};
          state.dual!.versions[id]=post.version;
          editor.message={...post,image:post.image.toJSON(),filename:"banner."+post.mime.split("/")[1]};
          state.dual!.materials[post.version]={text:post.text,version:post.version,mime:post.mime};
        }else editor.message=id===1?input.message:input.second!;
        const result=await prepare(editor,chat,undefined,id);
        return result===true?{reason:"ready",count:25,shared:10,threshold:25}:result;
      }catch(error){
        await logEvent({scope:"mailing",campaign:id,chatId:chat.id,chatName:chat.name,stage:editor.stage,level:"error",message:errorLabel(error)});
        if(managed && (error instanceof errors.TimeoutError || error instanceof LoadingTimeout))
          return {reason:"access_unknown"};
        throw error;
      }
    },
    async send(chat:Chat,id:Campaign,allowed:()=>boolean){
      const context={scope:"mailing" as const,campaign:id,chatId:chat.id,chatName:chat.name};
      await logEvent({...context,level:"info",stage:"Отправка",message:"Начата подготовка публикации"});
      try{
        return await send(editor,chat,allowed);
      }catch(error){
        await logEvent({...context,level:"error",stage:editor.stage,message:errorLabel(error),detail:"Нужна сверка в MAX"});
        if(managed && (editor.stage==="Подтверждение отправки" || editor.stage==="Нажатие кнопки отправки") &&
            (error instanceof LoadingTimeout || error instanceof errors.TimeoutError)) return undefined;
        throw error;
      }
    },
    afterConfirm:managed?async(chat:Chat,key:string)=>{
      const context={scope:"mailing" as const,campaign:state.dual!.active,chatId:chat.id,chatName:chat.name};
      await logEvent({...context,level:"info",stage:"Отправка",message:"MAX подтвердил публикацию"});
      const url=await captureLink(page,{chatId:chat.id,key}).catch(()=>undefined);
      if(!url) await logEvent({...context,level:"warning",stage:"Ссылка",message:"Пост вышел. MAX не вернул ссылку"});
    }:undefined,
    save,paused:pauseRequested,pausedAll:()=>pauseRequested("all")
  };
  return adapter;
}
