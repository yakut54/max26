import { db } from "./catalog-data.ts";
import { ensureSchema } from "./migrate.ts";
import { currentWorkspace, LEGACY_WORKSPACE } from "./workspace.ts";
import { savePublicationState, saveWorkerStatus } from "./state-store.ts";
import { emptyDual } from "../scheduler/dual.ts";
import { forever } from "../scheduler/recovery.ts";
import type { State } from "../scheduler/scheduler.ts";

export async function accountBinding() {
  const workspace = currentWorkspace();
  if (workspace === LEGACY_WORKSPACE) throw Error("Dedicated workspace required");
  await ensureSchema(db);
  const result = await db.query<{ link: string; bound: string | null }>(
    `SELECT u.max_link AS link, w.max_account AS bound FROM workspaces w
     JOIN users u ON u.id=w.owner_id AND u.workspace=w.key
     WHERE w.key=$1 AND u.confirmed_at IS NOT NULL AND u.max_link IS NOT NULL`, [workspace]);
  return result.rows[0];
}

export async function bindAccount(link: string) {
  const workspace = currentWorkspace();
  if (workspace === LEGACY_WORKSPACE) throw Error("Dedicated workspace required");
  await ensureSchema(db);
  const client = await db.connect();
  try {
    await client.query("BEGIN");
    const selected = await client.query(
      `SELECT w.max_account FROM workspaces w JOIN users u ON u.id=w.owner_id AND u.workspace=w.key
       WHERE w.key=$1 AND u.confirmed_at IS NOT NULL AND u.max_link=$2 FOR UPDATE OF u,w`, [workspace, link]);
    const row = selected.rows[0];
    if (!row || row.max_account && row.max_account !== link) throw Error("Account changed");
    if (!row.max_account) {
      await client.query("UPDATE workspaces SET max_account=$2 WHERE key=$1", [workspace, link]);
      const settings = { account: link, chats: [], campaigns: [] };
      await client.query("INSERT INTO max26_catalog(workspace,settings) VALUES($1,$2)", [workspace, settings]);
      const state: State = { chats: [], history: {}, journal: [], cursor: 0, nextAt: 0 };
      state.dual = emptyDual(state);
      await savePublicationState(state, client);
      const rules = { account: link, messagesBetweenPublications: { min: 25, max: 25 },
        sendIntervalSeconds: { min: 60, max: 180 }, dailyStartHour: 6, dailyStopHour: 23 };
      const payload = Buffer.from(JSON.stringify({ managed: true, rules })).toString("base64");
      await saveWorkerStatus({ payload, continuous: true, end: forever, startHour: 6, stopHour: 23, failures: 0 }, client);
    }
    await client.query("COMMIT");
    return true;
  } catch (error) {
    await client.query("ROLLBACK");
    if ((error as { constraint?: string }).constraint === "max26_bound_account") return false;
    throw error;
  } finally {
    client.release();
  }
}
