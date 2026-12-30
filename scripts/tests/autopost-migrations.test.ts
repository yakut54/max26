import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { db } from "../db/catalog.ts";
import { migrateSchema } from "../db/migrate.ts";

test("repeated startup keeps scheduled posts valid and prevents duplicate times", {
  skip: !process.env.DATABASE_URL,
}, async () => {
  const client = await db.connect();
  const migrate = async (file: string) => {
    const sql = await readFile(new URL("../db/migrations/" + file + ".sql", import.meta.url), "utf8");
    await client.query(sql);
  };
  const insert = `INSERT INTO max26_autopost
    (workspace,target,kind,slot,planned_at,at,state,source,fingerprint,content,photo_count)
    VALUES ('test','test','scheduled',NULL,123,123,'confirmed','test',$1,'test',1)`;
  try {
    await client.query("BEGIN");
    await client.query("SET LOCAL search_path = pg_temp");
    await migrate("003-autopost");
    await migrate("004-autopost-cycle");
    await migrate("007-autopost-banner");
    await migrate("010-scheduled-posts");
    await client.query("ALTER TABLE max26_autopost ADD CONSTRAINT max26_autopost_schedule_kind CHECK(kind <> 'scheduled')");
    await migrateSchema(client);
    const applied = await client.query("SELECT version,checksum,applied_at FROM max26_schema_history ORDER BY version");
    assert.ok(applied.rows.some(row=>row.version==="012"));
    await migrateSchema(client);
    assert.deepEqual((await client.query("SELECT version,checksum,applied_at FROM max26_schema_history ORDER BY version")).rows,applied.rows);
    for (let pass = 0; pass < 2; pass++) {
      await migrate("007-autopost-banner");
      await migrate("010-scheduled-posts");
      await migrate("012-autopost-schedule-repair");
      const result = await client.query(
        "SELECT conname FROM pg_constraint WHERE conrelid='max26_autopost'::regclass AND conname LIKE 'max26_autopost_schedule%'",
      );
      assert.deepEqual(result.rows, [{conname:"max26_autopost_scheduled_kind"}]);
    }
    await client.query(insert,["first"]);
    await assert.rejects(client.query(insert,["second"]), {
      code:"23505", constraint:"max26_autopost_scheduled_time",
    });
  } finally {
    await client.query("ROLLBACK");
    client.release();
    await db.end();
  }
});

test("a fresh database applies each version once and rejects changed checksums", {
  skip: !process.env.DATABASE_URL,
}, async () => {
  const {Pool}=await import("pg");
  const pool=new Pool({connectionString:process.env.DATABASE_URL});
  const client=await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("SET LOCAL search_path = pg_temp");
    await migrateSchema(client);
    await migrateSchema(client);
    await client.query(`INSERT INTO max26_autopost
      (workspace,target,kind,slot,planned_at,at,state,source,fingerprint,content,photo_count,review)
      VALUES ('test','test','listing',0,123,123,'pending','test','first','test',0,'{"step":1}')`);
    await client.query("UPDATE max26_autopost SET state='unconfirmed', review=NULL WHERE state='pending'");
    await client.query(`INSERT INTO max26_autopost
      (workspace,target,kind,slot,planned_at,at,state,source,fingerprint,content,photo_count)
      VALUES ('test','test','listing',1,456,456,'pending','test','second','test',0)`);
    await assert.rejects(client.query("UPDATE max26_autopost SET fingerprint='first' WHERE state='pending'"),
      {code:"23505",constraint:"max26_autopost_material"});
    await client.query("ROLLBACK");
    await client.query("BEGIN");
    await client.query("SET LOCAL search_path = pg_temp");
    await migrateSchema(client);
    await client.query("UPDATE max26_schema_history SET checksum='changed' WHERE version='007'");
    await assert.rejects(migrateSchema(client), /007-autopost-banner/);
  } finally {
    await client.query("ROLLBACK");
    client.release();
    await pool.end();
  }
});
