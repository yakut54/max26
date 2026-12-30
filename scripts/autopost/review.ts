import { createHash } from "node:crypto";
import type { BrowserContext } from "playwright";
import type { Message } from "../passenger/passenger.ts";
import { openChat } from "../max/max-tabs.ts";
import { waitForContent } from "../max/max-ready.ts";
import { readMessages, getImages } from "../max/max-messages.ts";
import { matchingMessage } from "../max/max-editor.ts";
import { waitForMedia } from "../max/message-media.ts";
import { captureLink } from "../post-link.ts";
import { logEvent } from "../events/event-store.ts";
import { errorLabel } from "../events/event-model.ts";
import type { Autopost } from "./autopost-model.ts";
import { finishAuto, nextReview, saveReview, type StoredEntry } from "./autopost-store.ts";

export const photoDigest = (photo:{data:string}) =>
  createHash("sha256").update(photo.data,"base64").digest("hex");

export function findReceipt(entry:StoredEntry,rows:Message[]) {
  const review=entry.review;
  if(!review || review.photos.length!==entry.photoCount) return;
  const expected:Message={
    key:"",forwarded:false,text:entry.content,links:review.links,images:review.photos,
  };
  const key=matchingMessage(rows,expected,new Set(review.previous),review.sentAt);
  const row=rows.find(item=>item.key===key);
  if(row && row.links?.length===review.links.length) return row;
}

async function readReceipt(context:BrowserContext,config:Autopost,entry:StoredEntry,account:string) {
  if(!entry.review) return;
  const page=await openChat(context,config.target,account,true);
  const main=page.getByRole("main");
  await waitForContent(main,"source");
  const row=findReceipt(entry,await readMessages(page,"channel",100));
  if(!row) return;
  if(entry.photoCount){
    const media=await waitForMedia(page,row.key,250);
    if(media.state!=="ready" || media.images.length!==entry.photoCount) return;
    if(!entry.content.trim()){
      const photos=await getImages(page,{...row,images:media.images});
      if(photos.some((photo,i)=>photoDigest(photo)!==entry.review!.photos[i])) return;
    }
  }
  if(new URL(page.url()).pathname!==config.target.id) return;
  return {url:await captureLink(page,{chatId:config.target.id,key:row.key},true).catch(()=>undefined)};
}

export async function reviewPost(context:BrowserContext,config:Autopost,entry:StoredEntry,account:string) {
  const review=entry.review;
  const event={scope:"auto" as const,stage:"Сверка",chatId:config.target.id,chatName:config.target.name};
  let detail="Публикация №"+entry.id;
  const receipt=await readReceipt(context,config,entry,account).catch(error=>{
    detail+=" · "+errorLabel(error);
    return undefined;
  });
  if(receipt){
    await finishAuto(config,entry.id,"confirmed",receipt.url,review!.sentAt);
    await logEvent({...event,level:"info",message:"Публикация подтверждена по истории MAX",detail});
    return;
  }
  const next=nextReview(review);
  if(next){
    await saveReview(config,entry.id,next);
    await logEvent({...event,level:"info",message:"Проверим канал повторно",detail});
    return;
  }
  await finishAuto(config,entry.id,"unconfirmed",undefined,review?.sentAt??entry.at);
  await logEvent({...event,level:"warning",message:"Отправка не подтверждена. Продолжаем цикл без повтора",detail});
}
