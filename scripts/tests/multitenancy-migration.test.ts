import { test } from "node:test";
import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import { db } from "../db/catalog.ts";
import { migrateSchema } from "../db/migrate.ts";

test("multi-tenancy migration upgrades an existing schema and repeats safely", {
  skip: !process.env.DATABASE_URL,
}, async () => {
  const client = await db.connect();
  const directory = new URL("../db/migrations/", import.meta.url);
  try {
    await client.query("BEGIN");
    await client.query("SET LOCAL search_path = pg_temp");
    const files = (await readdir(directory)).filter(name => name.endsWith(".sql")).sort();
    const foundation = files.find(name => name.startsWith("015-"));
    assert.ok(foundation);
    for (const name of files.filter(name => name < foundation)) {
      await client.query(await readFile(new URL(name, directory), "utf8"));
    }
    await client.query(`INSERT INTO max26_catalog(workspace,settings)
      VALUES ('max26-Y','{"account":"Y","chats":[],"campaigns":[]}')`);
    await client.query(`INSERT INTO max26_event
      (workspace,event_id,at,scope,level,stage,message)
      VALUES ('max26-Y','00000000-0000-0000-0000-000000000001',1,'system','info','stage','message')`);
    await migrateSchema(client);
    const tables = ["users", "workspaces", "sessions", "email_tokens", "auth_attempts",
      "mail_outbox", "max26_workspace_state", "max26_worker_status", "max26_pause", "max26_automation_flag"];
    for (const table of tables) {
      const result = await client.query("SELECT to_regclass($1)::text AS name", [table]);
      assert.equal(result.rows[0].name, table);
    }
    assert.equal((await client.query("SELECT count(*)::int AS count FROM max26_event")).rows[0].count, 1);
    const first = await client.query("SELECT version,checksum,applied_at FROM max26_schema_history ORDER BY version");
    assert.ok(first.rows.some(row => row.version === "015"));
    await migrateSchema(client);
    const second = await client.query("SELECT version,checksum,applied_at FROM max26_schema_history ORDER BY version");
    assert.deepEqual(second.rows, first.rows);
    const sql = await readFile(new URL(foundation, directory), "utf8");
    await client.query(sql);
    await client.query(sql);

    const userId = "11111111-1111-1111-1111-111111111111";
    await client.query("SAVEPOINT missing_workspace");
    await client.query(`INSERT INTO users(id,email,login,password_hash,workspace)
      VALUES ($1,'a@example.test','a','hash','tenant-a')`, [userId]);
    await assert.rejects(client.query("SET CONSTRAINTS users_workspace_fkey IMMEDIATE"), { code: "23503" });
    await client.query("ROLLBACK TO SAVEPOINT missing_workspace");
    await client.query(`INSERT INTO users(id,email,login,password_hash,workspace)
      VALUES ($1,'a@example.test','a','hash','tenant-a')`, [userId]);
    await client.query("INSERT INTO workspaces(key,owner_id) VALUES ('tenant-a',$1)", [userId]);
    await client.query("SET CONSTRAINTS users_workspace_fkey IMMEDIATE");
    await client.query("SAVEPOINT wrong_workspace");
    await assert.rejects(client.query(`INSERT INTO users(id,email,login,password_hash,workspace)
      VALUES ('22222222-2222-2222-2222-222222222222','b@example.test','b','hash','tenant-b')`), { code: "23503" });
    await client.query("ROLLBACK TO SAVEPOINT wrong_workspace");
    await client.query(`INSERT INTO max26_workspace_state(workspace,state)
      VALUES ('tenant-a','{"chats":[],"history":{},"cursor":3,"nextAt":0}')`);
    assert.equal((await client.query("SELECT count(*)::int AS count FROM max26_workspace_state")).rows[0].count, 1);
  } finally {
    await client.query("ROLLBACK").catch(() => undefined);
    client.release();
    await db.end();
  }
});
