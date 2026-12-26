import { randomUUID } from "node:crypto";
import { catalog, db, saveCampaign, material, saveCatalog, validateCampaign } from "./catalog.ts";
import type { Destination, Mailing } from "./admin-model.ts";
import { maxUrl, verify } from "./verify.ts";
import { assertWritableChat } from "./read-only-sources.ts";


type Operation={
  revision:number;
  action:string;
  campaign:Mailing;
  chat:Destination;
  image?:string|null;
};
export async function apply(op:Operation){
  const config=await catalog();
  if(!config||op.revision!==config.revision) throw Error("Обновите страницу. Настройки изменились.");
  if(op.action==="campaign"){
    const data=op.campaign;
    const old=config.campaigns.find(c=>c.id===data.id);
    if(!old&&data.id!==0) throw Error("Рассылка не найдена");
    const id=old?.id??Math.max(0,...config.campaigns.map(c=>c.id))+1;
    const item:Mailing={id,name:data.name.trim(),text:data.text,min:data.min,max:data.max,
      start:data.start,end:data.end,startsAt:data.startsAt,endsAt:data.endsAt,
      targets:data.targets,muted:data.muted,status:old?.status??"draft",version:""};
    if(op.image===null) item.status="draft";
    validateCampaign(item,config);
    if(config.campaigns.some(c=>c.id!==id&&c.status!=="archived"&&c.name.toLowerCase()===item.name.toLowerCase()))
      throw Error("Название уже используется");
    await saveCampaign(config,item,old,op.image);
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
      const name=data.name.trim();
      if(!name||name.length>150||data.url.length>1000) throw Error("Проверьте название и ссылку");
      const url=maxUrl(data.url);
      if(config.chats.some(c=>c!==old&&c.url===url)) throw Error("Ссылка уже добавлена");
      if(old&&old.id.startsWith("/-")&&old.url!==url&&url!=="https://web.max.ru"+old.id)
        throw Error("Для другой ссылки добавьте новый чат");
      assertWritableChat(name,old?.id);
      const item:Destination={id:old?.id??randomUUID(),name,url,approved:false,archived:false,disabled:old?.disabled??false,
        check:{at:0,description:"",pins:[],status:"unknown",reason:"Проверьте чат в MAX",incomplete:true}};
      if(old) Object.assign(old,item,{manuallyApproved:false});
      else config.chats.push(item);
    }else{
      if(!old) throw Error("Чат не найден");
      if(op.action==="verify"){
        const checked=await verify(old,config.account);
        if(config.chats.some(c=>c!==old&&c.id===checked.id)) throw Error("Этот чат уже добавлен под другой ссылкой");
        if(old.id!==checked.id) for(const campaign of config.campaigns){
          const replace=(id:string)=>id===old.id?checked.id:id;
          campaign.targets=campaign.targets.map(replace);
          campaign.muted=campaign.muted.map(replace);
        }
        Object.assign(old,checked);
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
    await apply(JSON.parse(Buffer.concat(chunks).toString("utf8")));
    console.log(JSON.stringify({ok:true}));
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
