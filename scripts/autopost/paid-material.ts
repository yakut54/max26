import { errorLabel } from "../events/event-model.ts";
import type pg from "pg";
import type { BrowserContext } from "playwright";
import { db, saveCatalog } from "../db/catalog.ts";
import { currentWorkspace } from "../db/workspace.ts";
import type { Catalog } from "../admin/admin-model.ts";
import { linkedHtml } from "../max/message-links.ts";
import type { Material } from "./autopost-max.ts";
import { postKey, readPost } from "./autopost-post.ts";
import { upcomingPosts, type Autopost } from "./autopost-model.ts";
import { logEvent } from "../events/event-store.ts";
import { preparationWindow } from "./paid-queue.ts";

export function verifiedCopy(post: Material): Material {
  const {message, images, source} = post;
  if (postKey(source) !== post.fingerprint || (!message.text.trim() && !images.length) ||
      images.length !== (message.photoCount ?? message.images?.length ?? 0) ||
      images.some(image => !image.data || !image.type))
    throw Error("Проверьте текст и вложения платного поста.");
  if (message.links?.length) linkedHtml(message.text, message.links);
  // Signed CDN URLs expire. Only the attachment count is needed for matching.
  return { ...post, message: { ...message, images: images.map((_,i) => String(i)) } };
}

export async function paidCopy(target: string, url: string) {
  const result = await db.query<{material: Material}>(
    "SELECT material FROM max26_paid_material WHERE workspace=$1 AND target=$2 AND url=$3",
    [currentWorkspace(),target,url]);
  if (result.rows.length) return verifiedCopy(result.rows[0].material);
}

async function storeCopy(client: pg.PoolClient | pg.Pool, target: string, post: Material) {
  await client.query(`INSERT INTO max26_paid_material(workspace,target,url,material)
    VALUES ($1,$2,$3,$4) ON CONFLICT DO NOTHING`, [currentWorkspace(),target,post.source,verifiedCopy(post)]);
}

export async function releaseCopies(client: pg.PoolClient, auto: Autopost) {
  await client.query(`DELETE FROM max26_paid_material
    WHERE workspace=$1 AND target=$2 AND NOT (url=ANY($3::text[]))`,
    [currentWorkspace(),auto.target.id,(auto.scheduled ?? []).map(post => post.url)]);
}

export async function savePaidSchedule(config: Catalog, material?: Material) {
  const client = await db.connect();
  try {
    await client.query("BEGIN");
    await saveCatalog(config,client);
    if (material) await storeCopy(client,config.autopost!.target.id,material);
    await releaseCopies(client,config.autopost!);
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

export async function scheduledMaterial(context: BrowserContext, target: string, url: string, account: string) {
  const saved = await paidCopy(target,url);
  if (saved) return saved;
  const post = verifiedCopy(await readPost(context,url,false,account));
  await storeCopy(db,target,post);
  return post;
}

// Existing schedules have only a link. Prepare them before the account is reserved.
export function createPrefetch() {
  const checked = new Map<string,number>();
  return (auto: Autopost, now: number) => {
    const post = upcomingPosts(auto.scheduled,now).find(item =>
      item.at > now + 60000 && item.at <= now + preparationWindow && (checked.get(item.url) ?? 0) <= now);
    if (!post) return;
    return async (context: BrowserContext, account: string) => {
      checked.set(post.url,now + 60000);
      const destination = {scope:"auto" as const,chatId:auto.target.id,chatName:auto.target.name,stage:"Подготовка платного поста"};
      try {
        await scheduledMaterial(context,auto.target.id,post.url,account);
        checked.set(post.url,post.at);
        await logEvent({...destination,level:"info",message:"Материал сохранён в базе",detail:post.url});
      } catch (error) {
        const reason = errorLabel(error);
        await logEvent({...destination,level:"warning",message:"Повторим подготовку через минуту",detail:reason});
      }
    };
  };
}
