import { test } from "node:test";
import assert from "node:assert/strict";
import { db, catalog } from "../db/catalog.ts";
import { currentWorkspace } from "../db/workspace.ts";
import { ensureSchema } from "../db/migrate.ts";
import { autoHistory, reserveAuto, finishAuto, saveReview, cancelPreparation } from "../autopost/autopost-store.ts";
import { paidCopy, savePaidSchedule } from "../autopost/paid-material.ts";
import { postKey } from "../autopost/autopost-post.ts";
import { prefix } from "../autopost/autopost-model.ts";
import { config } from "./autopost-fixture.ts";

test("PostgreSQL preserves paid debt, preparation and snapshots across successful and uncertain sends",{
  skip: !process.env.DATABASE_URL,
},async()=>{
  // Every connection uses its own temporary tables. Never access the production catalog.
  db.on("connect",client=>{void client.query("SET search_path TO pg_temp");});
  try {
    await ensureSchema(db);
    const source=prefix+"AaLCG5-LVsI";
    const message={key:"test",forwarded:false,text:"test",images:[]};
    const auto={...config,scheduled:[{at:60000,url:source},{at:120000,url:source}]};
    const material={kind:"link" as const,source,message,fingerprint:postKey(source),images:[]};
    await db.query("INSERT INTO pg_temp.max26_catalog(workspace,settings) VALUES($1,$2)",
      [currentWorkspace(),{account:"test",autopost:auto,campaigns:[],chats:[]}]);
    await savePaidSchedule((await catalog())!,material);
    assert.deepEqual(await paidCopy(auto.target.id,source),material);
    const reserve=(plannedAt:number)=>reserveAuto(auto,{
      kind:"scheduled",slot:null,plannedAt,at:Date.now(),source,fingerprint:String(plannedAt),
      content:"test",photoCount:0,preparation:{text:"test",links:[],photos:[]},
    });
    const first=await reserve(60000);
    assert.ok((await autoHistory(auto))[0].preparation);
    await cancelPreparation(auto,first);
    const later=await reserve(120000);
    await saveReview(auto,later,{step:0,sentAt:Date.now(),previous:[],photos:[],links:[]});
    assert.equal((await autoHistory(auto))[0].preparation,null);
    await finishAuto(auto,later,"confirmed");
    assert.deepEqual((await catalog())?.autopost?.scheduled,[auto.scheduled[0]]);
    const retry=await reserve(60000);
    await finishAuto(auto,retry,"unconfirmed");
    assert.deepEqual((await catalog())?.autopost?.scheduled,[auto.scheduled[0]]);
    assert.ok(await paidCopy(auto.target.id,source));
    const client=await db.connect();
    try {
      await assert.rejects(client.query(`INSERT INTO max26_autopost
        (workspace,target,kind,slot,planned_at,at,state,source,fingerprint,content,photo_count)
        SELECT workspace,target,kind,slot,planned_at,at,'pending',source,'new',content,photo_count
        FROM max26_autopost WHERE id=$1`,[retry]),{code:"23505",constraint:"max26_autopost_scheduled_time"});
    } finally {
      client.release();
    }
    await finishAuto(auto,retry,"confirmed");
    assert.equal((await catalog())?.autopost?.scheduled,undefined);
    assert.equal(await paidCopy(auto.target.id,source),undefined);
  } finally {
    await db.end();
  }
});
