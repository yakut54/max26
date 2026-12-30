import { createHash } from "node:crypto";
import { readFile, readdir, stat } from "node:fs/promises";
import { catalog, db, saveCatalog, workspace } from "../db/catalog.ts";
import { autoProgress, dayStart, type AutoAttempt, type AutoEntry, type Autopost, type AutoReport, type PostPreview } from "./autopost-model.ts";
import type { Trip } from "../passenger/passenger.ts";
import { restoreLegacyPlans } from "./legacy-plans.ts";

let initialized = false;
const cachedPictures = new Map<string,{signature:string; hash:string; image:{name:string;type:string;data:string}}>();
export async function ensureAutoStore() {
  if (initialized) return;
  const sql = await readFile(new URL("../db/migrations/003-autopost.sql", import.meta.url), "utf8");
  const client = await db.connect();
  try {
    await client.query("BEGIN");
    await client.query("SELECT pg_advisory_xact_lock(hashtext('max26-autopost-schema'))");
    await client.query(sql);
    await client.query(await readFile(new URL("../db/migrations/004-autopost-cycle.sql", import.meta.url), "utf8"));
    await client.query(await readFile(new URL("../db/migrations/005-autopost-original.sql", import.meta.url), "utf8"));
    await client.query(await readFile(new URL("../db/migrations/006-autopost-attempts.sql", import.meta.url), "utf8"));
    await client.query(await readFile(new URL("../db/migrations/007-autopost-banner.sql", import.meta.url), "utf8"));
    await client.query(await readFile(new URL("../db/migrations/008-event-log.sql", import.meta.url), "utf8"));
    await client.query(await readFile(new URL("../db/migrations/009-post-preview.sql", import.meta.url), "utf8"));
    await client.query(await readFile(new URL("../db/migrations/010-scheduled-posts.sql", import.meta.url), "utf8"));
    await client.query(await readFile(new URL("../db/migrations/011-autopost-decisions.sql", import.meta.url), "utf8"));
    await client.query(await readFile(new URL("../db/migrations/012-autopost-schedule-repair.sql", import.meta.url), "utf8"));
    await client.query("COMMIT");
    initialized = true;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

export async function storedPreview(url:string) {
  await ensureAutoStore();
  const result=await db.query<PostPreview>(
    'SELECT content AS text, thumbnails FROM max26_post_preview WHERE workspace=$1 AND url=$2',
    [workspace,url],
  );
  return result.rows[0];
}

export async function savePreview(url:string,preview:PostPreview) {
  await ensureAutoStore();
  await db.query(`INSERT INTO max26_post_preview (workspace,url,content,thumbnails)
    VALUES ($1,$2,$3,$4) ON CONFLICT (workspace,url) DO UPDATE
    SET content=EXCLUDED.content,thumbnails=EXCLUDED.thumbnails`,
    [workspace,url,preview.text,JSON.stringify(preview.thumbnails)]);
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
    await client.query("SELECT pg_advisory_xact_lock(hashtext($1))",["autopost:"+workspace]);
    const result=await work();
    await client.query("COMMIT");
    return result;
  } catch(error) {
    await client.query("ROLLBACK");
    throw error;
  } finally { client.release(); }
}

export type StoredEntry = AutoEntry & {trip?: Trip};
export async function autoHistory(config:Autopost) {
  await ensureAutoStore();
  const result = await db.query<StoredEntry>(`SELECT id,kind,slot,planned_kind AS "plannedKind",checks,cycle_size AS "cycleSize",planned_at::float8 AS "plannedAt",
    at::float8 AS at,state,source,fingerprint,content,photo_count AS "photoCount",trip,post_url AS "postUrl",source_url AS "sourceUrl"
    FROM max26_autopost WHERE workspace=$1 AND target=$2
    AND (at >= $3 OR id IN (SELECT id FROM max26_autopost WHERE workspace=$1 AND target=$2 ORDER BY id DESC LIMIT 500)) ORDER BY id DESC`, [workspace,config.target.id,dayStart(Date.now())]);
  return result.rows;
}

export async function recordAttempt(config: Autopost, attempt: AutoAttempt) {
  await ensureAutoStore();
  await db.query(`INSERT INTO max26_autopost_attempt(workspace,target,at,slot,kind,result,reason,retry_at,planned_kind,cycle_size,checks)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`, [workspace,config.target.id,attempt.at,attempt.slot,
    attempt.kind,attempt.result,attempt.reason,attempt.retryAt,attempt.plannedKind,attempt.cycleSize,JSON.stringify(attempt.checks)]);
}

export async function autoReport(config:Autopost, busy:boolean, error?:string,retryAt?:number): Promise<AutoReport> {
  const entries = await autoHistory(config);
  await restoreLegacyPlans(entries,config.target.id);
  const attempts = await db.query<AutoAttempt>(`SELECT at::float8 AS at,slot,kind,result,reason,planned_kind AS "plannedKind",cycle_size AS "cycleSize",checks,
    retry_at::float8 AS "retryAt" FROM max26_autopost_attempt
    WHERE workspace=$1 AND target=$2 ORDER BY id DESC LIMIT 100`, [workspace,config.target.id]);
  const today = entries.filter(e=>e.state!=="cancelled" && dayStart(e.at)===dayStart(Date.now()));
  const available = await pictures();
  const usedPictures = new Set(today.filter(e=>e.kind==="image").map(e=>e.fingerprint));
  const progress = autoProgress(entries, config.cycle.length, config.periodHours);
  progress.error = error;
  progress.nextAt=Math.max(progress.nextAt,retryAt??0);
  return {
    progress, busy, pictures:available.size, attempts:attempts.rows,
    usedPictures:[...available.keys()].filter(hash=>usedPictures.has(hash)).length,
    usedLinks:config.links.filter(url=>today.some(e=>e.kind==="link" && e.source===url)).length,
    entries:entries.map(({trip,...entry})=>entry)
  };
}

export async function reserveAuto(config: Autopost, entry: Omit<StoredEntry,"id"|"state">) {
  const result = await db.query(`INSERT INTO max26_autopost
    (workspace,target,kind,slot,planned_at,at,state,source,fingerprint,content,photo_count,trip,cycle_size,source_url,planned_kind,checks)
    VALUES($1,$2,$3,$4,$5,$6,'pending',$7,$8,$9,$10,$11,$12,$13,$14,$15) RETURNING id`,
    [workspace,config.target.id,entry.kind,entry.slot,entry.plannedAt,entry.at,entry.source,
      entry.fingerprint,entry.content,entry.photoCount,entry.trip,config.cycle.length,entry.sourceUrl,
      entry.plannedKind,JSON.stringify(entry.checks)]);
  return Number(result.rows[0].id);
}

export async function finishAuto(config:Autopost,id:number,status:"confirmed"|"cancelled",postUrl?:string,at=Date.now()) {
  const client=await db.connect();
  try {
    await client.query("BEGIN");
    const result=await client.query(`UPDATE max26_autopost SET state=$3,post_url=$4,at=$5
      WHERE workspace=$1 AND target=$2 AND id=$6 AND state='pending' RETURNING kind,planned_at::float8 AS planned`,
      [workspace,config.target.id,status,postUrl,at,id]);
    if (!result.rowCount) throw Error("Публикация уже проверена.");
    const row=result.rows[0];
    if(row.kind==="scheduled"){
      const current=await catalog(client);
      if(!current?.autopost || current.autopost.target.id!==config.target.id) throw Error("Канал изменился.");
      const remaining=current.autopost.scheduled?.filter(post=>post.daily || (post.at!==row.planned && post.at>at))
        .map(post=>post.daily && (row.planned-post.at)%86400000===0
          ? {...post,at:row.planned+86400000} : post);
      if(remaining?.length) current.autopost.scheduled=remaining;
      else delete current.autopost.scheduled;
      await saveCatalog(current,client);
    }
    await client.query("COMMIT");
  }catch(error){
    await client.query("ROLLBACK");
    throw error;
  }finally{client.release();}
}
