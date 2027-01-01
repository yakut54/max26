import type { Preparation } from "./preparation.ts";
import { completeSchedule, type RetryTimes } from "./paid-queue.ts";
import { releaseCopies } from "./paid-material.ts";
import { createHash } from "node:crypto";
import { readFile, readdir, stat } from "node:fs/promises";
import { catalog, db, saveCatalog } from "../db/catalog.ts";
import { currentWorkspace } from "../db/workspace.ts";
import { autoProgress, dayStart, type AutoAttempt, type AutoEntry, type Autopost, type AutoReport, type PostPreview } from "./autopost-model.ts";
import type { Trip } from "../passenger/passenger.ts";
import { restoreLegacyPlans } from "./legacy-plans.ts";
import { ensureSchema } from "../db/migrate.ts";

const cachedPictures = new Map<string,{signature:string; hash:string; image:{name:string;type:string;data:string}}>();
export const ensureAutoStore = () => ensureSchema(db);

export async function storedPreview(url:string) {
  await ensureAutoStore();
  const result=await db.query<PostPreview>(
    'SELECT content AS text, thumbnails FROM max26_post_preview WHERE workspace=$1 AND url=$2',
    [currentWorkspace(),url],
  );
  return result.rows[0];
}

export async function savePreview(url:string,preview:PostPreview) {
  await ensureAutoStore();
  await db.query(`INSERT INTO max26_post_preview (workspace,url,content,thumbnails)
    VALUES ($1,$2,$3,$4) ON CONFLICT (workspace,url) DO UPDATE
    SET content=EXCLUDED.content,thumbnails=EXCLUDED.thumbnails`,
    [currentWorkspace(),url,preview.text,JSON.stringify(preview.thumbnails)]);
}

export async function pictures() {
  const root = new URL("../../images/", import.meta.url);
  const files = await readdir(root, {withFileTypes:true}).catch((error:NodeJS.ErrnoException) => {
    if (error.code === "ENOENT") return [];
    throw error;
  });
  const result = new Map<string,{name:string; type:string; data:string}>();
  const names=new Set<string>();
  for (const file of files.sort((a,b)=>a.name.localeCompare(b.name,"ru"))) {
    if (!file.isFile() || !/\.(jpe?g|png|webp)$/i.test(file.name)) continue;
    const path = new URL(encodeURIComponent(file.name), root);
    const metadata=await stat(path);
    if (metadata.size < 16 || metadata.size > 5 * 1024 * 1024) continue;
    names.add(file.name);
    const signature=metadata.size+":"+metadata.mtimeMs+":"+metadata.ctimeMs;
    const cached=cachedPictures.get(file.name);
    if (cached?.signature===signature) {
      if(!result.has(cached.hash)) result.set(cached.hash,cached.image);
      continue;
    }
    const bytes = await readFile(path);
    const type = bytes.readUInt16BE() === 0xffd8 ? "image/jpeg" :
      bytes.readUInt32BE() === 0x89504e47 ? "image/png" :
      bytes.toString("ascii",0,4) === "RIFF" && bytes.toString("ascii",8,12) === "WEBP" ? "image/webp" : "";
    if (!type) continue;
    const hash = createHash("sha256").update(bytes).digest("hex");
    const image={name:file.name,type,data:bytes.toString("base64")};
    cachedPictures.set(file.name,{signature,hash,image});
    if (!result.has(hash)) result.set(hash,image);
  }
  for(const name of cachedPictures.keys()) if(!names.has(name)) cachedPictures.delete(name);
  return result;
}

export async function withAutopostLock<T>(work:()=>Promise<T>) {
  const client=await db.connect();
  try {
    await client.query("BEGIN");
    await client.query("SELECT pg_advisory_xact_lock(hashtext($1))",["autopost:"+currentWorkspace()]);
    const result=await work();
    await client.query("COMMIT");
    return result;
  } catch(error) {
    await client.query("ROLLBACK");
    throw error;
  } finally { client.release(); }
}

export type Review = {sentAt:number; step:number; previous:string[]; links:NonNullable<import("../passenger/passenger.ts").Message["links"]>; photos:string[]};
export type StoredEntry = AutoEntry & {trip?: Trip; review?:Review; preparation?:Preparation};
const reviewDelays = [15000,30000,60000];
export function reviewDue(entry:StoredEntry) {
  if (entry.preparation && !entry.review) return entry.at;
  return entry.review ? entry.review.sentAt+reviewDelays[entry.review.step] : entry.at+60000;
}
export function nextReview(review?:Review) {
  return review && review.step+1<reviewDelays.length ? {...review,step:review.step+1} : undefined;
}
export async function autoHistory(config:Autopost) {
  await ensureAutoStore();
  const result = await db.query<StoredEntry>(`SELECT id,kind,slot,planned_kind AS "plannedKind",checks,cycle_size AS "cycleSize",planned_at::float8 AS "plannedAt",
    at::float8 AS at,state,source,fingerprint,content,photo_count AS "photoCount",trip,review,preparation,post_url AS "postUrl",source_url AS "sourceUrl"
    FROM max26_autopost WHERE workspace=$1 AND target=$2
    AND (state='pending' OR (kind='scheduled' AND state='unconfirmed') OR at >= $3 OR id IN (SELECT id FROM max26_autopost WHERE workspace=$1 AND target=$2 ORDER BY id DESC LIMIT 500)) ORDER BY id DESC`, [currentWorkspace(),config.target.id,dayStart(Date.now())]);
  return result.rows;
}

export async function recordAttempt(config: Autopost, attempt: AutoAttempt) {
  await ensureAutoStore();
  await db.query(`INSERT INTO max26_autopost_attempt(workspace,target,at,slot,kind,result,reason,retry_at,planned_kind,cycle_size,checks)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`, [currentWorkspace(),config.target.id,attempt.at,attempt.slot,
    attempt.kind,attempt.result,attempt.reason,attempt.retryAt,attempt.plannedKind,attempt.cycleSize,JSON.stringify(attempt.checks)]);
}

export async function autoReport(config:Autopost, busy:boolean, error?:string,retryAt?:number,paidRetries?:RetryTimes,waitingForListing?:boolean): Promise<AutoReport> {
  const entries = (await autoHistory(config)).map(({trip,review,preparation,...entry})=>({
    ...entry, originalText:trip?.originalText,
    reviewAt:entry.state==="pending" ? reviewDue({...entry,review}) : undefined,
  }));
  await restoreLegacyPlans(entries,config.target.id);
  const attempts = await db.query<AutoAttempt>(`SELECT at::float8 AS at,slot,kind,result,reason,planned_kind AS "plannedKind",cycle_size AS "cycleSize",checks,
    retry_at::float8 AS "retryAt" FROM max26_autopost_attempt
    WHERE workspace=$1 AND target=$2 ORDER BY id DESC LIMIT 100`, [currentWorkspace(),config.target.id]);
  const today = entries.filter(e=>e.state!=="cancelled" && dayStart(e.at)===dayStart(Date.now()));
  const available = await pictures();
  const usedPictures = new Set(today.filter(e=>e.kind==="image").map(e=>e.fingerprint));
  const progress = autoProgress(entries, config.cycle.length, config.periodHours);
  progress.error = error;
  progress.waitingForListing = waitingForListing;
  progress.paidRetries = paidRetries;
  progress.nextAt=Math.max(progress.nextAt,retryAt??0);
  return {
    progress, busy, pictures:available.size, attempts:attempts.rows,
    usedPictures:[...available.keys()].filter(hash=>usedPictures.has(hash)).length,
    usedLinks:config.links.filter(url=>today.some(e=>e.kind==="link" && e.source===url)).length,
    entries
  };
}

export async function reserveAuto(config: Autopost, entry: Omit<StoredEntry,"id"|"state">) {
  await ensureAutoStore();
  const result = await db.query(`INSERT INTO max26_autopost
    (workspace,target,kind,slot,planned_at,at,state,source,fingerprint,content,photo_count,trip,cycle_size,source_url,planned_kind,checks,preparation)
    VALUES($1,$2,$3,$4,$5,$6,'pending',$7,$8,$9,$10,$11,$12,$13,$14,$15,$16) RETURNING id`,
    [currentWorkspace(),config.target.id,entry.kind,entry.slot,entry.plannedAt,entry.at,entry.source,
      entry.fingerprint,entry.content,entry.photoCount,entry.trip,config.cycle.length,entry.sourceUrl,
      entry.plannedKind,JSON.stringify(entry.checks),entry.preparation]);
  return Number(result.rows[0].id);
}

export async function cancelPreparation(config:Autopost,id:number) {
  const result = await db.query(`UPDATE max26_autopost SET state='cancelled'
    WHERE workspace=$1 AND target=$2 AND id=$3 AND state='pending'`,[currentWorkspace(),config.target.id,id]);
  if(result.rowCount!==1) throw Error("Не удалось отменить подготовку поста.");
}

export async function saveReview(config:Autopost,id:number,review:Review) {
  const result=await db.query(`UPDATE max26_autopost SET review=$4,preparation=NULL
    WHERE workspace=$1 AND target=$2 AND id=$3 AND state='pending'`,[currentWorkspace(),config.target.id,id,review]);
  if(!result.rowCount) throw Error("Публикация уже проверена.");
}

export async function finishAuto(config:Autopost,id:number,status:"confirmed"|"cancelled"|"unconfirmed",postUrl?:string,at=Date.now()) {
  const client=await db.connect();
  try {
    await client.query("BEGIN");
    const result=await client.query(`UPDATE max26_autopost SET state=$3,post_url=$4,at=$5,review=NULL,preparation=NULL
      WHERE workspace=$1 AND target=$2 AND id=$6
        AND (state='pending' OR (kind='scheduled' AND state='unconfirmed' AND $3 IN ('confirmed','cancelled'))) RETURNING kind,source,planned_at::float8 AS planned`,
      [currentWorkspace(),config.target.id,status,postUrl,at,id]);
    if (!result.rowCount) throw Error("Публикация уже проверена.");
    const row=result.rows[0];
    if(row.kind==="scheduled" && status!=="unconfirmed"){
      const current=await catalog(client);
      if(!current?.autopost || current.autopost.target.id!==config.target.id) throw Error("Канал изменился.");
      const remaining=status==="confirmed" ? completeSchedule(current.autopost.scheduled ?? [],row.planned,row.source) : current.autopost.scheduled;
      if(remaining?.length) current.autopost.scheduled=remaining;
      else delete current.autopost.scheduled;
      await saveCatalog(current,client);
      await releaseCopies(client,current.autopost);
    }
    await client.query("COMMIT");
  }catch(error){
    await client.query("ROLLBACK");
    throw error;
  }finally{client.release();}
}
