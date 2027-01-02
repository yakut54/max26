import { db, material, type CaptionPart } from "./db/catalog.ts";
import type { ChatEdit, Destination, Mailing, Schedule } from "./admin/admin-model.ts";
import { dailyLabel } from "./admin/admin-model.ts";
import { previewLink } from "./autopost/autopost-inspect.ts";
import { previewEntry } from "./autopost/entry-preview.ts";
import { withAutopostLock } from "./autopost/autopost-store.ts";
import { type Autopost } from "./autopost/autopost-model.ts";
import { eventPage, logEvent } from "./events/event-store.ts";
import { errorLabel, type LogEvent, type LogFilter } from "./events/event-model.ts";
import { applyOperation } from "./admin/admin-operation.ts";
import { kindLabels } from "./autopost/autopost-model.ts";
import { formatTime } from "./scheduler/scheduler.ts";
import { requestReview } from "./mailings/reconcile.ts";
import type { ReviewRequest } from "./scheduler/mailing-review.ts";

export type Operation={
  filter?:LogFilter;
  revision:number;
  action:string;
  campaign:Mailing;
  chat:ChatEdit & Partial<Pick<Destination,"approved"|"check">>;
  image?:string|null;
  banners?:string[];
  caption?:CaptionPart[];
  schedule?:Schedule;
  cycle?:Autopost["cycle"];
  listingReplacement?:Autopost["listingReplacement"] | null;
  periodHours?:number;
  sources?:Array<string | Autopost["sources"][number]>;
  links?:string[];
  url?:string;
  entryId?:number;
  times?:number[];
  daily?:boolean;
  replaceAt?:number;
  review?:ReviewRequest;
};
const commands:Record<string,string>={
  autopostTarget:"Канал автопостинга подключён",
  autopostSchedule:"Добавлены посты по расписанию",
  autopostRemoveSchedule:"Пост удалён из расписания",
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
  if(op.action==="mailingReview"){
    if(!op.review) throw Error("Выберите отправку для сверки.");
    return requestReview(op.review);
  }
  if(op.action==="autopostEntryPreview") return previewEntry(op.entryId);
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
    const result=await (["autopostTarget","autopostConfirm","autopostCancel","autopostSettings","autopostStart","autopostPreview","autopostCheck","autopostSchedule","autopostRemoveSchedule"].includes(op.action)
      ? withAutopostLock(()=>applyOperation(op)) : applyOperation(op));
    const detail=op.action==="autopostSettings" && op.cycle ? "Цикл · "+op.cycle.length+" · "+(op.periodHours??1)+" ч · "+
      op.cycle.map((kind,i)=>(i+1)+" "+kindLabels[kind]).join(" · ") +
      (op.listingReplacement===undefined ? "" : " · Замена объявления · "+(op.listingReplacement?kindLabels[op.listingReplacement]:"Отключена")) :
      op.action==="autopostSchedule" ? (op.daily?"Ежедневно":"Разово")+" · "+op.url+" · "+op.times!.map(formatTime).join(" · ") :
      op.action==="autopostRemoveSchedule" ? formatTime(op.replaceAt!) :
      op.action==="chat" && op.chat.dailyWindow ? dailyLabel(op.chat.dailyWindow):
      op.action==="verify"?op.chat.check?.reason:
      Number.isSafeInteger(op.entryId)?"Публикация №"+op.entryId:undefined;
    await logEvent({...context,level:op.action==="verify"&&!op.chat.approved?"warning":"info",message:command,detail});
    return op.action==="chat"?{check:{status:op.chat.check?.status}}:result;
  }catch(error){
    await logEvent({...context,level:"error",message:errorLabel(error),detail:command});
    throw error;
  }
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
