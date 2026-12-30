import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { db } from "../db/catalog.ts";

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
