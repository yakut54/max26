import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { initialAutopost, autoTiming, autoProgress, alternatives, dayStart, cycleInterval, validatePeriodHours, type AutoEntry } from "./autopost-model.ts";
import { originalMessageUrl } from "./post-ref.ts";
import { compactAutopostTabs, editorIssue, postKey, resolvePostKey } from "./autopost-max.ts";
import { chatTab, matchingMessage, servicePage, sourceTab } from "./max-messages.ts";
import type { BrowserContext } from "playwright";
import { db } from "./catalog.ts";

const time=(clock:string)=>Date.parse("2026-12-27T"+clock+"+07:00");
const config={...initialAutopost(),status:"active" as const};
const entry=(slot:number|null,at:number):AutoEntry=>({
  id:1,slot,kind:slot===null?"greeting":"listing",at,plannedAt:at,state:"confirmed",
  source:"test",content:"",photoCount:0,fingerprint:"test"
});

test("reuse the channel tab after MAX returns to its home page and keep one source reader",async()=>{
  const tabs = [
    {name:"",path:"/",empty:true},
    {name:chatTab(config.target.id),path:"/",empty:true},
    {name:chatTab(config.target.id),path:"/",empty:true},
    ...config.sources.map(source=>({name:chatTab(source.id),path:source.id,empty:true})),
    {name:chatTab(config.target.id),path:config.target.id,empty:false},
  ].map(tab=>({
    ...tab, closed:false,
    url:()=>"https://web.max.ru"+tab.path,
    async evaluate(_fn:unknown, arg?:unknown) {
      if (typeof arg==="string") this.name=arg;
      return arg===undefined ? this.name : this.empty;
    },
    async close(){this.closed=true;},
  }));
  const context={pages:()=>tabs.filter(tab=>!tab.closed),newPage:()=>assert.fail("Unexpected tab")} as unknown as BrowserContext;
  await compactAutopostTabs(context,config);
  assert.equal(context.pages().length,3);
  assert.equal(tabs[0].closed,false);
  const target=tabs.at(-1)!;
  assert.equal(target.closed,false);
  target.path="/";
  for(let i=0;i<10;i++){
    assert.equal(await servicePage(context,chatTab(config.target.id),"Y"),target);
    assert.equal(await servicePage(context,sourceTab,"Y"),tabs[3]);
  }
  assert.equal(context.pages().length,3);
});

test("channel preparation distinguishes blocked editing and drafts without clearing user content",()=>{
  assert.match(editorIssue(false,0,"",true)!,/недоступен для ввода/);
  assert.match(editorIssue(true,1,"",true)!,/вложением/);
  assert.match(editorIssue(true,0,"draft",false)!,/текстовый черновик/);
  assert.equal(editorIssue(true,0,"draft",true),undefined);
  assert.equal(editorIssue(true,0,"",true),undefined);
});

test("a local message key needs the exact public link, even for identical captions",async()=>{
  const url=config.links[0];
  const messages=["-1","-2"].map(key=>({key,text:"Объявление",forwarded:false,images:["photo"]}));
  const copy=async(key:string)=>key==="-1"?config.links[1]:url;
  assert.equal(await resolvePostKey(url,messages,"Объявление",copy),"-2");
  await assert.rejects(resolvePostKey(url,messages,"Объявление",async()=>config.links[1]),/не удалось подтвердить/);
  assert.equal(await resolvePostKey(url,[{...messages[0],key:postKey(url)}],"",async()=>assert.fail()),postKey(url));
});

test("the configured links match the approved list and resolve to distinct MAX post keys",async()=>{
  const plan=await readFile(new URL("../PLAN.md",import.meta.url),"utf8");
  const urls=plan.split("### Ссылки на публикации нашего канала")[1].match(/https:\/\/max.ru\/channel_gruzidogruzipereezdKrai\/[\w-]+/g);
  assert.deepEqual(config.links,urls);
  assert.equal(new Set(config.links.map(postKey)).size,20);
  assert.equal(postKey(config.greeting),"117821392097463516");
  assert.throws(()=>postKey("https://example.org/post/AaKV7o7pTNw"));
  assert.equal(config.sources.length,4);
  assert.equal(initialAutopost().status,"draft");
});

test("two complete cycles keep the position and delay after restart",()=>{
  const history:AutoEntry[]=[];
  let now=time("10:00:00");
  for(let i=0;i<20;i++){
    const progress=autoProgress(history);
    assert.equal(progress.slot,i%10);
    const timing=autoTiming(config,progress,now,0);
    assert.equal(timing.due,true);
    assert.equal(timing.kind,config.cycle[i%10]);
    history.unshift(entry(progress.slot,now));
    assert.equal(autoTiming(config,autoProgress(history),now+359999,0).due,false);
    now+=360000;
  }
  assert.equal(autoProgress(history).slot,0);
});

test("the greeting reserves the last minute and runs outside the daily window",()=>{
  const restricted={...config,start:600,end:1200};
  const before=autoProgress([entry(4,time("07:58:00"))]);
  const reserved=autoTiming(restricted,before,time("08:01:00"),0);
  assert.equal(reserved.reserved,true);
  assert.equal(reserved.due,false);
  const greeting=autoTiming(restricted,before,time("08:02:00"),0);
  assert.equal(greeting.kind,"greeting");
  assert.equal(greeting.due,true);
  const next=autoProgress([entry(null,time("08:02:04")),entry(4,time("07:58:00"))]);
  assert.equal(next.slot,5);
  assert.equal(autoTiming(restricted,next,time("08:02:10"),0).due,false);
  assert.equal(autoTiming(restricted,next,time("08:02:10"),0).nextAt,time("10:00:00"));
  assert.equal(autoTiming({...config,status:"paused"},before,time("08:02:00"),0).due,false);
  assert.equal(autoTiming(config,before,time("08:02:00"),time("08:02:24")).due,false);
  assert.equal(autoTiming(config,before,time("08:02:24"),time("08:02:24")).due,true);
});

test("the daily banner runs independently at 14:02 and never advances the cycle",()=>{
  const restricted={...config,start:600,end:720};
  const history=[entry(3,time("11:58:00")),entry(null,time("08:02:00"))];
  const before=autoProgress(history);
  assert.equal(autoTiming(restricted,before,time("14:01:00"),0).reserved,true);
  const timing=autoTiming(restricted,before,time("14:02:00"),0);
  assert.equal(timing.kind,"banner");
  assert.equal(timing.due,true);
  assert.equal(autoTiming({...restricted,status:"paused"},before,time("14:02:00"),0).due,false);
  assert.equal(autoTiming(restricted,before,time("14:02:00"),time("14:02:20")).due,false);
  const sent=autoProgress([{...entry(null,time("14:02:10")),kind:"banner"},...history]);
  assert.equal(sent.slot,before.slot);
  assert.equal(sent.nextAt,before.nextAt);
  assert.equal(autoTiming(config,sent,time("14:03:10"),0).kind,config.cycle[before.slot]);
  assert.equal(autoTiming(config,sent,time("14:03:10"),0).banner,time("14:02:00")+86400000);
  assert.equal(autoTiming({...config,bannerEnabledAt:time("19:00:00")},before,time("19:01:00"),0).kind,"listing");
  assert.equal(autoTiming(config,before,time("14:08:00"),0).kind,"banner");
});

test("an uncertain send blocks retries and cancelled entries do not advance the cycle",()=>{
  const history=[{...entry(1,time("10:10:00")),state:"pending" as const},entry(0,time("10:04:00"))];
  const progress=autoProgress(history);
  assert.equal(autoTiming(config,progress,time("11:00:00"),0).due,false);
  assert.equal(autoProgress([{...history[0],state:"cancelled"},history[1]]).slot,1);
  assert.equal(autoProgress([{...history[0],state:"confirmed"},history[1]]).slot,2);
});

test("a channel receipt must be new, unique and match the text and image count",()=>{
  const sentAt=time("08:02:53");
  const post={key:"source",text:"Доброе утро",forwarded:false,images:["source.jpg"]};
  const receipt={...post,key:"published",at:sentAt+1000,images:["channel.jpg"]};
  assert.equal(matchingMessage([receipt],post,new Set(),sentAt),receipt.key);
  assert.equal(matchingMessage([receipt],post,new Set([receipt.key]),sentAt),undefined);
  assert.equal(matchingMessage([{...receipt,at:sentAt-1}],post,new Set(),sentAt),undefined);
  assert.equal(matchingMessage([{...receipt,images:[]}],post,new Set(),sentAt),undefined);
  assert.equal(matchingMessage([receipt,{...receipt,key:"another"}],post,new Set(),sentAt),undefined);
});

test("daily limits change at local midnight and fallback keeps the scheduled position",()=>{
  assert.equal(dayStart(time("00:00:00"))-dayStart(time("00:00:00")-1),86400000);
  assert.deepEqual(alternatives("listing"),["listing","image","link"]);
  assert.deepEqual(alternatives("image"),["image","listing","link"]);
  assert.deepEqual(alternatives("link"),["link","listing","image"]);
  assert.equal(autoProgress([{...entry(3,time("10:00:00")),kind:"image"}]).slot,4);
});

test("the cycle uses its period after restart and ignores fixed daily posts",()=>{
  const sent=time("10:00:00");
  for(const [length,hours,interval] of [[7,2,1028572],[17,3,635295],[1,5,18000000]]){
    const history=[entry(null,sent+60000),entry(length-1,sent)];
    const progress=autoProgress(history,length,hours);
    assert.equal(progress.slot,0);
    assert.equal(progress.nextAt,sent+interval);
    assert.equal(cycleInterval(length,hours),interval);
    const settings={...config,periodHours:hours,cycle:Array(length).fill("listing"),banner:undefined};
    assert.equal(autoTiming(settings,progress,sent+interval-1,0).due,false);
    assert.equal(autoTiming(settings,progress,sent+interval,0).due,true);
  }
  assert.equal(autoProgress([entry(0,sent)],7).nextAt,sent+cycleInterval(7,1));
});

test("seven posts in three hours keep the same spacing when the order repeats",()=>{
  const settings={...config,cycle:config.cycle.slice(0,7),periodHours:3,banner:undefined};
  const history:AutoEntry[]=[];
  const spacing=1542858;
  let now=time("10:00:00");
  for(let index=0;index<21;index++){
    const progress=autoProgress(history,settings.cycle.length,settings.periodHours);
    assert.equal(progress.slot,index%7);
    assert.equal(autoTiming(settings,progress,now,0).due,true);
    history.unshift(entry(progress.slot,now));
    now+=spacing;
    const next=autoProgress(history,settings.cycle.length,settings.periodHours);
    assert.equal(next.nextAt,now);
    assert.equal(autoTiming(settings,next,now-1,0).due,false);
  }
});

test("only whole periods of one to five hours are valid",()=>{
  for(const value of [1,2,3,4,5]) assert.equal(validatePeriodHours(value),value);
  for(const value of [0,6,1.5,NaN,Infinity]) assert.throws(()=>validatePeriodHours(value));
});

test("resizing a running cycle uses the new cadence and preserves pending receipts",()=>{
  const sent=time("10:00:00");
  const history=[{...entry(8,sent),cycleSize:10}];
  assert.equal(autoProgress(history,6).slot,0);
  assert.equal(autoProgress(history,6).nextAt,sent+600000);
  assert.equal(autoProgress(history,20).slot,9);
  assert.equal(autoProgress(history,20).nextAt,sent+180000);
  assert.equal(autoProgress([entry(19,sent)],20).slot,0);
  assert.equal(autoProgress([entry(null,sent),...history],1).nextAt,sent+3600000);
  const pending={...entry(9,sent),state:"pending" as const};
  assert.equal(autoProgress([pending,...history],1).pending,pending);
});

test("original links preserve the full MAX message ID and reject invalid inputs",()=>{
  const id="117855766105256880";
  const chat="/-70946073315842";
  const url=originalMessageUrl(chat,id)!;
  assert.equal(url,"https://max.ru/c/-70946073315842/AaK1MeFvc7A");
  assert.equal(Buffer.from(url.split("/").at(-1)!,"base64url").readBigUInt64BE().toString(),id);
  assert.equal(originalMessageUrl(chat,"-1798336241977"),undefined);
  assert.equal(originalMessageUrl(chat,"18446744073709551616"),undefined);
  assert.equal(originalMessageUrl("/other",id),undefined);
});

test.after(async()=>db.end());
