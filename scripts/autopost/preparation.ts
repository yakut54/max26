import type { BrowserContext } from "playwright";
import { db } from "../db/catalog.ts";
import { currentWorkspace } from "../db/workspace.ts";
import { logEvent } from "../events/event-store.ts";
import { openChat } from "../max/max-tabs.ts";
import { waitForChat } from "../max/max-ready.ts";
import type { Autopost } from "./autopost-model.ts";
import type { Material } from "./autopost-max.ts";
import type { StoredEntry } from "./autopost-store.ts";
import { discardOwnDraft, editorIsClear, unmatchedDraft } from "./draft-recovery.ts";
import { photoDigest } from "./review.ts";

export function preparation(post: Material) {
  return { text:post.message.text, links:post.message.links ?? [], photos:post.images.map(photoDigest) };
}
export type Preparation = ReturnType<typeof preparation>;

export async function recoverEditor(context: BrowserContext, config: Autopost, account: string, row: StoredEntry) {
  if (!row.preparation || row.review || row.state !== "cancelled") return;
  const target = config.target;
  const page = await openChat(context,target,account,true);
  await waitForChat(page,target.id);
  if (!await editorIsClear(context,target.id)) {
    const cleared = await discardOwnDraft(page,target.id,row.preparation).catch(() => false);
    if (!cleared) throw Error(unmatchedDraft);
    await logEvent({scope:"auto",level:"info",chatId:target.id,chatName:target.name,
      stage:"Восстановление редактора",message:"Удалён черновик планировщика до отправки",detail:"Попытка №"+row.id});
  }
  await db.query(`UPDATE max26_autopost SET preparation=NULL
    WHERE workspace=$1 AND target=$2 AND id=$3 AND state='cancelled'`,[currentWorkspace(),target.id,row.id]);
  delete row.preparation;
}
