import { test } from "node:test";
import assert from "node:assert/strict";
import { bannerDay, bannerVersions, dailyBannerVersion, selectBanner } from "../admin/banners.ts";
import { fixture, rules } from "./independent-fixture.ts";
import { processChat } from "../scheduler/dual.ts";
import { syncQueues } from "../scheduler/queues.ts";
import { db, catalog, material, saveCampaign } from "../db/catalog.ts";
import { currentWorkspace } from "../db/workspace.ts";
import { ensureSchema } from "../db/migrate.ts";

const midnight = Date.parse("2027-01-01T00:00:00+07:00");

test("daily rotation uses Novosibirsk dates across a restart and the year boundary",()=>{
  const {item}=fixture();
  const daily={...item,extraBanners:["b","c"],bannerMode:"daily" as const,bannerStartDay:bannerDay(midnight-1)};
  assert.equal(dailyBannerVersion(daily,midnight-1),"a");
  assert.equal(dailyBannerVersion(JSON.parse(JSON.stringify(daily)),midnight),"b");
  assert.equal(dailyBannerVersion(daily,midnight+86399999),"b");
  assert.equal(dailyBannerVersion(daily,midnight+86400000),"c");
  assert.equal(dailyBannerVersion(daily,midnight+2*86400000),"a");
  assert.equal(dailyBannerVersion(item,midnight),"a");
});

test("a random banner survives a retry and the journal stores the actual version",async()=>{
  const {item,state,dual,adapter,clock,config}=fixture();
  item.extraBanners=["b","c"];
  item.bannerMode="random";
  syncQueues(state,config,clock);
  const q=dual.first;
  const draw=(max:number)=>max-1;
  q.nextBanner=selectBanner(item,midnight,undefined,undefined,draw);
  assert.equal(q.nextBanner,"c");
  syncQueues(state,config,clock);
  assert.equal(selectBanner(item,midnight,q.nextBanner,undefined,()=>0),"c");
  assert.equal(dual.versions[1],"c");
  await processChat(state,rules,adapter,state.chats[0],1,1000,clock.now,clock.draw);
  assert.equal(state.journal?.at(-1)?.version,"c");
  assert.equal(q.nextBanner,undefined);
  assert.equal(selectBanner(item,midnight,q.nextBanner,q.lastBanner,draw),"b");
  assert.equal(dual.versions[2],"b");
});

test("PostgreSQL keeps all banners and deletes only unused images",{
  skip: !process.env.DATABASE_URL,
},async()=>{
  db.on("connect",client=>{void client.query("SET search_path TO pg_temp");});
  try {
    await ensureSchema(db);
    const {config,item}=fixture();
    const draft={...item,status:"draft" as const,version:"",bannerMode:"daily" as const};
    const image=(byte:number)=>"data:image/png;base64,"+Buffer.from("89504e470d0a1a0a"+String(byte).repeat(16),"hex").toString("base64");
    await db.query("INSERT INTO pg_temp.max26_catalog(workspace,settings) VALUES($1,$2)",
      [currentWorkspace(),{...config,campaigns:[]}]);
    await saveCampaign((await catalog())!,draft,undefined,undefined,undefined,[image(1),image(2)]);
    let current=(await catalog())!;
    let saved=current.campaigns[0];
    const versions=bannerVersions(saved);
    assert.equal(versions.length,2);
    assert.equal(saved.bannerMode,"daily");
    const firstDay=saved.bannerStartDay;
    await assert.rejects(saveCampaign(current,{...saved},saved,undefined,undefined,[versions[0],image(1)]),/уже добавлен/);
    await saveCampaign(current,{...saved,text:"Updated"},saved);
    current=(await catalog())!;
    saved=current.campaigns[0];
    assert.equal(saved.bannerStartDay,firstDay);
    const updated=bannerVersions(saved);
    for(const version of updated) assert.equal((await material(version)).text,"Updated");
    await assert.rejects(material(versions[0]),/не найден/);
    await saveCampaign(current,{...saved},saved,undefined,undefined,[updated[1]]);
    assert.equal((await catalog())!.campaigns[0].version,updated[1]);
    await assert.rejects(material(updated[0]),/не найден/);
    assert.ok((await material(updated[1])).image.length);
    current=(await catalog())!;
    saved=current.campaigns[0];
    await saveCampaign(current,{...saved},saved,undefined,undefined,[]);
    await assert.rejects(material(updated[1]),/не найден/);
    current=(await catalog())!;
    saved=current.campaigns[0];
    await saveCampaign(current,{...saved},saved,undefined,undefined,[image(2)]);
    assert.equal((await catalog())!.campaigns[0].version,updated[1]);
  } finally {
    await db.end();
  }
});
