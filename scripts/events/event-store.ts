import { createHash, randomUUID } from "node:crypto";
import { mkdir, readFile, readdir, rename, unlink, writeFile } from "node:fs/promises";
import { db } from "../db/catalog.ts";
import { currentWorkspace } from "../db/workspace.ts";
import { ensureSchema } from "../db/migrate.ts";
import { dayStart } from "../autopost/autopost-model.ts";
import { logPageSize, type LogEvent, type LogFilter, type LogPage, type LogRow } from "./event-model.ts";

const spoolPath = (workspace: string) =>
  (process.env.MAX26_PROFILE_DIR ?? "/profile") + "/max26-events-" +
  createHash("sha256").update(workspace).digest("hex");

async function insert(row:LogRow, workspace=currentWorkspace()){
  await ensureSchema(db);
  await db.query(`INSERT INTO max26_event
    (workspace,event_id,at,scope,level,campaign,chat_id,chat_name,stage,message,detail)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
    ON CONFLICT (workspace,event_id) DO NOTHING`,
    [workspace,row.id,row.at,row.scope,row.level,row.campaign,row.chatId,row.chatName,
      row.stage,row.message,row.detail]);
}

// Keep failed writes in the profile. The UUID makes replay safe across readers and restarts.
export async function flushSpool(workspace=currentWorkspace()){
  const spool=spoolPath(workspace);
  const files=await readdir(spool).catch((error:NodeJS.ErrnoException)=>{
    if(error.code==="ENOENT") return [];
    throw error;
  });
  for(const file of files){
    if(!/^[a-f0-9-]{36}\.json$/.test(file)) continue;
    const path=spool+"/"+file;
    try{
      const row:LogRow=JSON.parse(await readFile(path,"utf8"));
      await insert(row, workspace);
      await unlink(path);
    }catch(error){
      if((error as NodeJS.ErrnoException).code!=="ENOENT") throw error;
    }
  }
}

export async function logEvent(event:LogEvent){
  if(!process.env.DATABASE_URL) return;
  const workspace=currentWorkspace();
  const attempt=process.env.MAX26_ATTEMPT;
  const detail=attempt && event.level!=="info" ? [event.detail,"Попытка "+attempt].filter(Boolean).join(" · ") : event.detail;
  const row:LogRow={...event,detail,at:Date.now(),id:randomUUID()};
  try{
    await insert(row, workspace);
  }catch{
    try{
      const spool=spoolPath(workspace);
      await mkdir(spool,{recursive:true,mode:0o700});
      const path=spool+"/"+row.id;
      await writeFile(path+".tmp",JSON.stringify(row),{mode:0o600,flush:true});
      await rename(path+".tmp",path+".json");
    }catch{
      console.error("Не удалось сохранить событие в базе или в профиле.");
    }
  }
}

export function eventConditions(filter:LogFilter, workspace=currentWorkspace()){
  const where=["workspace=$1"];
  const values:(string|number)[]=[workspace];
  const param=(value:string|number)=>"$"+values.push(value);
  if(!filter||!Number.isSafeInteger(filter.page)||filter.page<1||filter.page>1000000||
    typeof filter.scope!=="string"||typeof filter.level!=="string"||
    typeof filter.query!=="string"||filter.query.length>160||
    (filter.date!==undefined&&(!Number.isSafeInteger(filter.date)||filter.date<0||filter.date>8640000000000000)))
    throw Error("Проверьте фильтры журнала.");
  if(filter.scope){
    if(["mailing","auto","system"].includes(filter.scope)) where.push("scope="+param(filter.scope));
    else if(/^[1-9]\d{0,8}$/.test(filter.scope)) where.push("scope='mailing' AND campaign="+param(Number(filter.scope)));
    else throw Error("Проверьте раздел журнала.");
  }
  if(filter.level){
    if(!["info","warning","error"].includes(filter.level)) throw Error("Проверьте уровень события.");
    where.push("level="+param(filter.level));
  }
  if(filter.date!==undefined){
    const start=dayStart(filter.date);
    where.push("at >= "+param(start)+" AND at < "+param(start+86400000));
  }
  if(filter.query.trim()){
    const term=param(filter.query.trim());
    where.push("strpos(lower(concat_ws(' ',chat_name,chat_id,stage,message,detail)),lower("+term+"))>0");
  }
  return {where:where.join(" AND "),values};
}

export async function eventPage(filter:LogFilter):Promise<LogPage>{
  const workspace=currentWorkspace();
  const {where,values}=eventConditions(filter, workspace);
  await ensureSchema(db);
  await flushSpool(workspace);
  const count=await db.query("SELECT count(*)::int AS total FROM max26_event WHERE "+where,values);
  const total:number=count.rows[0].total;
  const page=Math.max(1,Math.min(filter.page,Math.ceil(total/logPageSize)));
  const result=await db.query<LogRow>(`SELECT event_id AS id,at::float8 AS at,scope,level,campaign,
    chat_id AS "chatId",chat_name AS "chatName",stage,message,detail
    FROM max26_event WHERE ${where} ORDER BY at DESC,id DESC LIMIT ${logPageSize} OFFSET ${(page-1)*logPageSize}`,values);
  return {total,page,rows:result.rows};
}
