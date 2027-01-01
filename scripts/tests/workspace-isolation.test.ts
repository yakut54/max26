import { after, test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, unlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { db } from "../db/catalog.ts";
import { migrateSchema } from "../db/migrate.ts";
import { assertWorkspace, currentWorkspace, LEGACY_WORKSPACE, runWithWorkspace, socketName } from "../db/workspace.ts";
import { catalog, material, saveCatalog, storePost } from "../db/catalog-data.ts";
import {
  isStopped, readPause, readPublicationState, readWorkerStatus,
  savePublicationState, saveWorkerStatus, setStopped, writePause,
} from "../db/state-store.ts";
import type { State } from "../scheduler/scheduler.ts";
import type { Catalog } from "../admin/admin-model.ts";

const empty = (): State => ({ chats: [], history: {}, cursor: 0, nextAt: 0 });

after(async () => {
  if (process.env.DATABASE_URL) await db.end();
});

test("workspace context is validated and isolated between concurrent tasks", async () => {
  assert.equal(assertWorkspace("tenant-a"), "tenant-a");
  assert.throws(() => assertWorkspace("bad workspace"));
  assert.throws(() => assertWorkspace(""));
  assert.notEqual(socketName("worker", LEGACY_WORKSPACE), socketName("worker", "tenant-a"));
  await Promise.all([
    runWithWorkspace("tenant-a", async () => {
      await Promise.resolve();
      assert.equal(currentWorkspace(), "tenant-a");
      assert.equal(socketName("worker"), socketName("worker", "tenant-a"));
    }),
    runWithWorkspace("tenant-b", async () => {
      await Promise.resolve();
      assert.equal(currentWorkspace(), "tenant-b");
    }),
  ]);
});

test("PostgreSQL state, pauses, flags, catalog and materials use the active workspace", {
  skip: !process.env.DATABASE_URL,
}, async () => {
  const client = await db.connect();
  try {
    await client.query("BEGIN");
    await client.query("SET LOCAL search_path = pg_temp");
    await migrateSchema(client);
    const a = "tenant-a";
    const b = "tenant-b";
    const stateA: State = { ...empty(), cursor: 1 };
    const stateB: State = { ...empty(), cursor: 2 };
    await runWithWorkspace(a, () => savePublicationState(stateA, client));
    await runWithWorkspace(b, () => savePublicationState(stateB, client));
    assert.equal((await runWithWorkspace(a, () => readPublicationState(client)))?.cursor, 1);
    assert.equal((await runWithWorkspace(b, () => readPublicationState(client)))?.cursor, 2);
    assert.equal(await readPublicationState(client, "tenant-c"), undefined);

    await runWithWorkspace(a, () => saveWorkerStatus(
      { payload: "a", end: 1, startHour: 0, stopHour: 1, failures: 0 }, client));
    await runWithWorkspace(b, () => saveWorkerStatus(
      { payload: "b", end: 2, startHour: 0, stopHour: 1, failures: 0 }, client));
    assert.equal((await runWithWorkspace(a, () => readWorkerStatus(client)))?.payload, "a");
    assert.equal((await runWithWorkspace(b, () => readWorkerStatus(client)))?.payload, "b");

    await runWithWorkspace(a, () => writePause("all", true, client));
    await runWithWorkspace(b, () => writePause("1", true, client));
    assert.equal(await runWithWorkspace(a, () => readPause("all", client)), true);
    assert.equal(await runWithWorkspace(a, () => readPause("1", client)), false);
    assert.equal(await runWithWorkspace(b, () => readPause("all", client)), false);
    assert.equal(await runWithWorkspace(b, () => readPause("1", client)), true);

    await runWithWorkspace(a, () => setStopped(true, client));
    assert.equal(await runWithWorkspace(a, () => isStopped(client)), true);
    assert.equal(await runWithWorkspace(b, () => isStopped(client)), false);
    await runWithWorkspace(a, () => setStopped(false, client));
    assert.equal(await runWithWorkspace(a, () => isStopped(client)), false);

    await runWithWorkspace(a, () => storePost({
      text: "A", html: "<b>A</b>", image: Buffer.from("a"), mime: "image/png", version: "1", bold: 1,
    }, client));
    await runWithWorkspace(b, () => storePost({
      text: "B", html: "<b>B</b>", image: Buffer.from("b"), mime: "image/png", version: "1", bold: 1,
    }, client));
    assert.equal((await runWithWorkspace(a, () => material("1", client))).text, "A");
    assert.equal((await runWithWorkspace(b, () => material("1", client))).text, "B");

    const settings = (account: string) => ({ account, chats: [], campaigns: [] });
    await client.query(
      "INSERT INTO max26_catalog(workspace,settings) VALUES ($1,$2),($3,$4)",
      [a, settings("a"), b, settings("b")],
    );
    const configA = (await runWithWorkspace(a, () => catalog(client))) as Catalog;
    const configB = (await runWithWorkspace(b, () => catalog(client))) as Catalog;
    assert.equal(configA.account, "a");
    assert.equal(configB.account, "b");
    await runWithWorkspace(a, () => saveCatalog({ ...configA, account: "a2" }, client));
    assert.equal((await runWithWorkspace(a, () => catalog(client)))?.account, "a2");
    assert.equal((await runWithWorkspace(b, () => catalog(client)))?.account, "b");
  } finally {
    await client.query("ROLLBACK").catch(() => undefined);
    client.release();
  }
});

test("legacy profile files migrate once into the legacy workspace only", {
  skip: !process.env.DATABASE_URL,
}, async () => {
  const client = await db.connect();
  const directory = await mkdtemp(join(tmpdir(), "max26-state-"));
  const previous = process.env.MAX26_PROFILE_DIR;
  process.env.MAX26_PROFILE_DIR = directory;
  try {
    await client.query("BEGIN");
    await client.query("SET LOCAL search_path = pg_temp");
    await migrateSchema(client);
    const state: State = { ...empty(), cursor: 7 };
    const worker = { payload: "legacy", end: 10, startHour: 0, stopHour: 1, failures: 0 };
    await writeFile(join(directory, "max26-publications-Y.json"), JSON.stringify(state));
    await writeFile(join(directory, "max26-worker.json"), JSON.stringify(worker));
    await writeFile(join(directory, "max26-pause.json"), "true");
    await writeFile(join(directory, "max26-pause-2.json"), "false");
    await writeFile(join(directory, "max26-stop"), "");
    assert.equal((await readPublicationState(client, LEGACY_WORKSPACE))?.cursor, 7);
    assert.deepEqual(await readWorkerStatus(client, LEGACY_WORKSPACE), worker);
    assert.equal(await readPause("1", client, LEGACY_WORKSPACE), true);
    assert.equal(await readPause("2", client, LEGACY_WORKSPACE), false);
    assert.equal(await isStopped(client, LEGACY_WORKSPACE), true);
    assert.equal(await readPublicationState(client, "tenant-b"), undefined);
    assert.equal(await readWorkerStatus(client, "tenant-b"), undefined);
    assert.equal(await readPause("1", client, "tenant-b"), false);
    assert.equal(await isStopped(client, "tenant-b"), false);
    await unlink(join(directory, "max26-publications-Y.json"));
    await unlink(join(directory, "max26-worker.json"));
    await unlink(join(directory, "max26-pause.json"));
    await unlink(join(directory, "max26-stop"));
    assert.equal((await readPublicationState(client, LEGACY_WORKSPACE))?.cursor, 7);
    assert.deepEqual(await readWorkerStatus(client, LEGACY_WORKSPACE), worker);
    assert.equal(await readPause("1", client, LEGACY_WORKSPACE), true);
    assert.equal(await isStopped(client, LEGACY_WORKSPACE), true);
    await savePublicationState({ ...state, cursor: 9 }, client, LEGACY_WORKSPACE);
    assert.equal(JSON.parse(await readFile(join(directory, "max26-publications-Y.json"), "utf8")).cursor, 9);
    await writePause("1", false, client, LEGACY_WORKSPACE);
    assert.equal(await readFile(join(directory, "max26-pause.json"), "utf8"), "false");
    await setStopped(false, client, LEGACY_WORKSPACE);
    await assert.rejects(readFile(join(directory, "max26-stop"), "utf8"), { code: "ENOENT" });
  } finally {
    if (previous === undefined) delete process.env.MAX26_PROFILE_DIR;
    else process.env.MAX26_PROFILE_DIR = previous;
    await client.query("ROLLBACK").catch(() => undefined);
    client.release();
    await rm(directory, { recursive: true, force: true });
  }
});
