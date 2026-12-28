import { randomInt } from "node:crypto";
import { type Chat } from "../scheduler/scheduler.ts";
import { processChat, queue } from "../scheduler/dual.ts";
import { pauseRequested } from "../pause.ts";
import { type Adapter } from "../scheduler/dual.ts";
import { type Editor } from "./publication-editor.ts";
import { prepare } from "./publication-prepare.ts";
import { send } from "./publication-send.ts";

export async function manual(editor:Editor, adapter:Adapter, chats:Chat[], start:number) {
  const {state,managed,rules,end}=editor;
  const {save}=adapter;
  const first=process.argv.find(arg=>arg.startsWith("--first-send="));
  if(managed) throw Error("Use the managed scheduler");
  if(state.dual){
    const id=process.argv.includes("--campaign=2")?2:1;
    const chat=state.chats.find(c=>c.name===first?.slice(13));
    const q=queue(state.dual,id);
    if(!chat||q.history[chat.id]||state.run?.status!=="running"||q.pausedAt===undefined||
      Date.now()<(start)||state.run.end!==end||state.pending)
      throw Error("Invalid first publication");
    if(!await processChat(state,rules,adapter,chat,id,end,Date.now,randomInt)) throw Error("Not ready");
    await save(state);
    if(!q.history[chat.id]) throw Error("Threshold not reached");
    return;
  }
  if(first){
    const chat=state.chats.find(c=>c.name===first.slice(13));
    if(!chat||state.history[chat.id]||state.pending||state.run?.status!=="running"||
      state.pausedAt===undefined||state.cursor!==0||Date.now()>=end||await pauseRequested())
      throw Error("Invalid first publication");
    if(await prepare(editor,chat)!==true) throw Error("First publication not ready");
    state.pending=chat.id;
    await save(state);
    const key=await send(editor,chat,()=>Date.now()<end);
    const publication={key,threshold:rules.messagesBetweenPublications.max};
    state.history[chat.id]=publication;
    const at=Date.now();
    state.journal??=[];
    state.journal.push({...publication,chatId:chat.id,at,source:"confirmed"});
    state.checks??={};
    state.checks[chat.id]={at,reason:"confirmed"};
    delete state.pending;
    await save(state);
    return;
  }
  const target=process.argv.find(arg=>arg.startsWith("--refresh-check="));
  if(target||process.argv.includes("--refresh-counts")){
    const targets=target?state.chats.filter(c=>c.name===target.slice(16)):state.chats;
    if(!targets.length||state.pending) throw Error("Invalid target");
    state.checks??={};
    for(const chat of targets){
      const prior=state.history[chat.id];
      const result=await prepare(editor,chat,prior);
      state.checks[chat.id]={at:Date.now(),...(result===true?{reason:"ready",count:prior?.threshold??rules.messagesBetweenPublications.max,threshold:prior?.threshold??rules.messagesBetweenPublications.max}:result)};
      await save(state);
      console.log(chat.name,state.checks[chat.id]);
    }
    return;
  }
  for(const chat of chats) {
    console.log("Checking",chat.name);
    const result=await prepare(editor,chat,state.history[chat.id]);
    console.log(result===true?"ready":result,chat.name);
  }
  return;
}
