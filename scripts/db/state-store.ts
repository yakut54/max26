import type pg from "pg";
import { db } from "./catalog-data.ts";
import { ensureSchema } from "./migrate.ts";
import { currentWorkspace, LEGACY_WORKSPACE } from "./workspace.ts";
import { legacyFile, legacyStopFile, mirrorLegacy } from "./legacy-state.ts";
import type { WorkerConfig } from "../scheduler/worker-status.ts";
import type { State } from "../scheduler/scheduler.ts";

const pauseFile = (scope: string) => scope === "1" ? "max26-pause.json" : "max26-pause-" + scope + ".json";

async function ready(client: pg.Pool | pg.PoolClient) {
  if (client === db) await ensureSchema(db);
}

export async function readPublicationState(
  client: pg.Pool | pg.PoolClient = db,
  workspace = currentWorkspace(),
): Promise<State | undefined> {
  await ready(client);
  const query = "SELECT state FROM max26_workspace_state WHERE workspace=$1";
  const result = await client.query<{ state: State }>(query, [workspace]);
  if (result.rows[0]) return result.rows[0].state;
  if (workspace !== LEGACY_WORKSPACE) return;
  const raw = await legacyFile("max26-publications-Y.json");
  if (!raw) return;
  const state = JSON.parse(raw) as State;
  await client.query(
    `INSERT INTO max26_workspace_state(workspace,state,updated_at)
     VALUES ($1,$2,now()) ON CONFLICT (workspace) DO NOTHING`,
    [workspace, state],
  );
  return (await client.query<{ state: State }>(query, [workspace])).rows[0].state;
}

export async function savePublicationState(
  state: State,
  client: pg.Pool | pg.PoolClient = db,
  workspace = currentWorkspace(),
) {
  await ready(client);
  await client.query(
    `INSERT INTO max26_workspace_state(workspace,state,updated_at)
     VALUES ($1,$2,now()) ON CONFLICT (workspace) DO UPDATE
     SET state=EXCLUDED.state,updated_at=now()`,
    [workspace, state],
  );
  await mirrorLegacy(workspace, "max26-publications-Y.json", JSON.stringify(state));
}

export async function heartbeat() {
  await db.query("UPDATE max26_workspace_state SET updated_at=now() WHERE workspace=$1", [currentWorkspace()]);
}

export async function readWorkerStatus(
  client: pg.Pool | pg.PoolClient = db,
  workspace = currentWorkspace(),
): Promise<WorkerConfig | undefined> {
  await ready(client);
  const query = "SELECT status FROM max26_worker_status WHERE workspace=$1";
  const result = await client.query<{ status: WorkerConfig }>(query, [workspace]);
  if (result.rows[0]) return result.rows[0].status;
  if (workspace !== LEGACY_WORKSPACE) return;
  const raw = await legacyFile("max26-worker.json");
  if (!raw) return;
  const status = JSON.parse(raw) as WorkerConfig;
  await client.query(
    `INSERT INTO max26_worker_status(workspace,status,updated_at)
     VALUES ($1,$2,now()) ON CONFLICT (workspace) DO NOTHING`,
    [workspace, status],
  );
  return (await client.query<{ status: WorkerConfig }>(query, [workspace])).rows[0].status;
}

export async function saveWorkerStatus(
  status: WorkerConfig,
  client: pg.Pool | pg.PoolClient = db,
  workspace = currentWorkspace(),
) {
  await ready(client);
  await client.query(
    `INSERT INTO max26_worker_status(workspace,status,updated_at)
     VALUES ($1,$2,now()) ON CONFLICT (workspace) DO UPDATE
     SET status=EXCLUDED.status,updated_at=now()`,
    [workspace, status],
  );
  await mirrorLegacy(workspace, "max26-worker.json", JSON.stringify(status));
}

export async function readPause(
  scope: string,
  client: pg.Pool | pg.PoolClient = db,
  workspace = currentWorkspace(),
): Promise<boolean> {
  await ready(client);
  const query = "SELECT paused FROM max26_pause WHERE workspace=$1 AND scope=$2";
  const result = await client.query<{ paused: boolean }>(query, [workspace, scope]);
  if (result.rows[0]) return result.rows[0].paused;
  if (workspace !== LEGACY_WORKSPACE) return false;
  const raw = await legacyFile(pauseFile(scope));
  if (raw === undefined) return false;
  const paused: unknown = JSON.parse(raw);
  if (typeof paused !== "boolean") throw Error("Invalid pause setting");
  await client.query(
    `INSERT INTO max26_pause(workspace,scope,paused,updated_at)
     VALUES ($1,$2,$3,now()) ON CONFLICT (workspace,scope) DO NOTHING`,
    [workspace, scope, paused],
  );
  return (await client.query<{ paused: boolean }>(query, [workspace, scope])).rows[0].paused;
}

export async function writePause(
  scope: string,
  paused: boolean,
  client: pg.Pool | pg.PoolClient = db,
  workspace = currentWorkspace(),
) {
  await ready(client);
  await client.query(
    `INSERT INTO max26_pause(workspace,scope,paused,updated_at)
     VALUES ($1,$2,$3,now()) ON CONFLICT (workspace,scope) DO UPDATE
     SET paused=EXCLUDED.paused,updated_at=now()`,
    [workspace, scope, paused],
  );
  await mirrorLegacy(workspace, pauseFile(scope), JSON.stringify(paused));
}

export async function isStopped(
  client: pg.Pool | pg.PoolClient = db,
  workspace = currentWorkspace(),
): Promise<boolean> {
  await ready(client);
  const query = "SELECT stopped FROM max26_automation_flag WHERE workspace=$1";
  const result = await client.query<{ stopped: boolean }>(query, [workspace]);
  if (result.rows[0]) return result.rows[0].stopped;
  if (workspace !== LEGACY_WORKSPACE) return false;
  if (!await legacyStopFile()) return false;
  await client.query(
    `INSERT INTO max26_automation_flag(workspace,stopped,updated_at)
     VALUES ($1,true,now()) ON CONFLICT (workspace) DO NOTHING`,
    [workspace],
  );
  return (await client.query<{ stopped: boolean }>(query, [workspace])).rows[0].stopped;
}

export async function setStopped(
  stopped: boolean,
  client: pg.Pool | pg.PoolClient = db,
  workspace = currentWorkspace(),
) {
  await ready(client);
  await client.query(
    `INSERT INTO max26_automation_flag(workspace,stopped,updated_at)
     VALUES ($1,$2,now()) ON CONFLICT (workspace) DO UPDATE
     SET stopped=EXCLUDED.stopped,updated_at=now()`,
    [workspace, stopped],
  );
  await mirrorLegacy(workspace, "max26-stop", stopped ? "" : undefined);
}
