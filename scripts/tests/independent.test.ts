import { test } from "node:test";
import assert from "node:assert/strict";
import { queue } from "../scheduler/dual.ts";
import { checkCounts } from "../scheduler/dual-count.ts";
import { syncQueues } from "../scheduler/queues.ts";
import { initialAutopost } from "../autopost/autopost-defaults.ts";
import { deleteArchivedCampaign } from "../db/catalog.ts";
import { nextCampaignId } from "../admin/admin-model.ts";
import { changedHistory } from "../max/chat-history.ts";
import { fixture } from "./independent-fixture.ts";

test("a changed last message and a gap in the feed are distinct",()=>{
  const row=(index:number)=>({key:String(index),index,incoming:true,outgoing:false,advertisement:false,media:false,bold:0,minute:0});
  const start=[row(1),row(2)];
  assert.equal(changedHistory(start,start),undefined);
  assert.equal(changedHistory(start,[row(2),row(3)]),"feed_changed");
  assert.equal(changedHistory(start,[row(1),row(3)]),"incomplete");
});

test("uncertain delivery blocks only the affected chat, including after restart",async()=>{
  const {adapter,config,run,state,sent}=fixture();
  config.chats.push({...config.chats[0],id:"/-2",name:"two",url:"https://web.max.ru/-2"});
  for(const campaign of config.campaigns) campaign.targets.push("/-2");
  const send=adapter.send;
  let attempts=0;
  adapter.send=async(chat,id,allowed)=>{
    if(chat.id==="/-1"){attempts++;return undefined;}
    return send(chat,id,allowed);
  };
  await run(61000);
  assert.equal(state.pending,undefined);
  assert.equal(state.reviews?.["/-1"].campaign,1);
  assert.equal(attempts,1);
  assert.equal(sent.length,1);
  await run(200000);
  assert.equal(attempts,1);
  assert.ok(sent.length>1);
  assert.ok(state.journal?.every(entry=>entry.chatId==="/-2"));
});
test("a changed feed is checked once more in the same chat before sending",async()=>{
  const {adapter,config,run,sent,state}=fixture();
  config.campaigns[1].status="archived";
  let checks=0;
  adapter.prepare=async()=>({reason:++checks===1?"feed_changed":"ready",count:25,shared:10});
  await run(5000);
  assert.deepEqual(sent,[[1,2000]]);
  assert.deepEqual(state.visits?.map(v=>[v.reason,v.retry]),[["feed_changed",true],["ready",false]]);
});
test("two incomplete reads skip the chat without sending",async()=>{
  const {adapter,config,run,sent,state}=fixture();
  config.campaigns[1].status="archived";
  adapter.prepare=async()=>({reason:"incomplete",count:25,shared:10,gap:"unavailable"});
  await run(5000);
  assert.deepEqual(sent,[]);
  assert.equal(state.visits?.length,2);
  assert.equal(state.visits?.at(-1)?.retry,false);
});
test("deleting a mailing cannot reuse its number or delete an active mailing",async()=>{
  const {config}=fixture();
  await assert.rejects(()=>deleteArchivedCampaign(config,1),/архива/);
  assert.equal(nextCampaignId({...config,campaigns:[],lastCampaignId:7}),8);
});
test("each mailing runs on its own clock with one shared account floor",async()=>{
  const {sent,run,dual}=fixture();
  await run(7300000);
  assert.deepEqual(sent.filter(([id])=>id===2),[[2,60000],[2,7260000]]);
  assert.equal(sent.filter(([id])=>id===1).length,9);
  assert.equal(dual.second.nextAt,14460000);
  for(let i=1;i<sent.length;i++) assert.ok(sent[i][1]-sent[i-1][1]>=60000);
});

test("campaigns opening at 06:00 alternate checks even when the first chat is skipped",async()=>{
  const {config,adapter,run,sent,clock,item}=fixture();
  const start=Date.parse("2026-12-30T06:00:00+07:00");
  await clock.wait(start-1000);
  config.chats.push({...config.chats[0],id:"/-2"});
  item.targets.push("/-2");
  const visits:number[]=[];
  adapter.prepare=async(_,id)=>{
    visits.push(id);
    return id===1 ? {reason:"threshold",count:2} : {reason:"ready",count:25,shared:10};
  };
  await run(start+1);
  assert.deepEqual(visits,[1,2]);
  assert.deepEqual(sent,[[2,start]]);
  await run(start+60001);
  assert.deepEqual(visits,[1,2,1]);
});

test("a common opening does not allow two posts in the same chat",async()=>{
  const {adapter,run,sent,clock,dual}=fixture();
  const start=Date.parse("2026-12-30T06:00:00+07:00");
  await clock.wait(start-1000);
  const rows=Array.from({length:25},(_,i)=>({key:"in"+i,incoming:true,outgoing:false,advertisement:false}));
  adapter.prepare=async(chat,id)=>checkCounts(dual,chat.id,id,rows,clock.now());
  const send=adapter.send;
  adapter.send=async(chat,id,allowed)=>{
    const key=await send(chat,id,allowed);
    rows.push({key:key!,incoming:false,outgoing:true,advertisement:true});
    return key;
  };
  await run(start+60001);
  assert.deepEqual(sent,[[1,start]]);
  assert.equal(dual.second.checks["/-1"].reason,"shared");
  assert.equal(dual.second.checks["/-1"].shared,0);
});
test("the account chooses autoposting before a mailing, and global pause stops both",async()=>{
  const {adapter,config,run,dual,sent}=fixture();
  config.autopost={...initialAutopost(),status:"active"};
  let blocked=true;
  let posted=false;
  adapter.pausedAll=async()=>blocked;
  adapter.autopost=async(_,now)=>{
    if(posted) return false;
    posted=true;
    dual.nextAt=now+60000;
    return true;
  };
  await run(1000);
  assert.equal(posted,false);
  assert.deepEqual(sent,[]);
  blocked=false;
  await run(61001);
  assert.equal(posted,true);
  assert.deepEqual(sent,[[1,61000]]);
});
test("pause, restart and interval edits preserve history and deadlines",async()=>{
  const {adapter,dual,run,config,sent}=fixture();
  adapter.paused=async id=>id===1;
  await run(5000);
  assert.deepEqual(sent,[[2,0]]);
  assert.equal(dual.second.nextAt,7200000);
  config.campaigns[1].min=config.campaigns[1].max=60;
  config.revision++;
  adapter.paused=async()=>false;
  await run(62000);
  assert.deepEqual(sent,[[2,0],[1,60000]]);
  assert.equal(dual.second.nextAt,3600000);
  assert.equal(dual.second.history["/-1"].key,"1");
});
test("empty passes wait independently, disabled and archived targets are skipped",async()=>{
  const {adapter,config,run,dual,sent}=fixture();
  adapter.prepare=async(_,id)=>id===1?{reason:"threshold",count:2}:{reason:"ready",count:25,shared:10};
  await run(5000);
  assert.deepEqual(sent,[[2,0]]);
  assert.equal(dual.first.nextAt,900000);
  config.chats[0].disabled=true;
  config.revision++;
  await run(901000);
  assert.deepEqual(dual.first.targets,[]);
  assert.equal(dual.first.pass,2);
});
test("third campaign shares the 10 gap without counting other campaigns as incoming",()=>{
  const {state,clock,config,item,dual}=fixture();
  config.campaigns.push({...item,id:3});
  syncQueues(state,config,clock);
  const row=(key:string,own=false)=>({key,incoming:!own,outgoing:own,advertisement:own});
  const rows=Array.from({length:25},(_,i)=>row(String(i)));
  rows.splice(16,0,row("own",true));
  dual.shared["/-1"]={key:"own",threshold:10};
  assert.equal(checkCounts(dual,"/-1",3,rows,1).reason,"shared");
  assert.equal(queue(dual,3).checks["/-1"].count,25);
  assert.equal(checkCounts(dual,"/-1",3,[...rows,row("26")],2).reason,"ready");
});

test("a mailing cannot take the account if its preparation reaches a paid reservation",async()=>{
  const {adapter,config,clock,sent,run}=fixture();
  config.autopost={...initialAutopost(),status:"active",scheduled:[{url:"paid",at:61000}]};
  adapter.prepare=async()=>{
    await clock.wait(2000);
    return {reason:"ready",count:25,shared:10};
  };
  await run(5000);
  assert.deepEqual(sent,[]);
});

test("paid work runs before chat reviews or mailing preparation",async()=>{
  const {adapter,config,state,run}=fixture();
  config.autopost={...initialAutopost(),status:"active",scheduled:[{url:"paid",at:0}]};
  state.reviews={"/-1":{campaign:1,at:0,version:"a"}};
  adapter.autopost=async()=>true;
  adapter.review=async()=>assert.fail("Unexpected review");
  adapter.prepare=async()=>assert.fail("Unexpected mailing");
  await run(1000);
});
