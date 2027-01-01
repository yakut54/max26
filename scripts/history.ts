import { connect } from "node:net";
import { setTimeout as sleep } from "node:timers/promises";
import { journalFor, type State } from "./scheduler/scheduler.ts";
// Static import: a dynamic one would deadlock on the pause.ts <-> history.ts cycle.
import { pauseRequested } from "./pause.ts";
import { catalog, db } from "./db/catalog.ts";
import { currentWorkspace, socketName } from "./db/workspace.ts";
import { readPublicationState, readWorkerStatus } from "./db/state-store.ts";
import { postRef, validPostUrl } from "./max/post-ref.ts";
import { queue, queues } from "./scheduler/dual.ts";
import type { Catalog } from "./admin/admin-model.ts";
import { autoReport } from "./autopost/autopost-store.ts";

export function report(state: State,config?:Catalog,links=new Map<string,string>()) {
  const journal = journalFor(state);
  const dual=state.dual;
  const first=dual?.first??state;
  const checks=first.checks;
  return {
    config,
    visits:state.visits?.filter(visit=>visit.campaign!==undefined).slice(-100),
    queues:dual&&config&&Object.fromEntries(config.campaigns.map(({id})=>{
      const {cursor,pass,nextAt,pausedAt,targets,checks}=queue(dual,id);
      return [id,{cursor,pass,nextAt,pausedAt,targets,checks}];
    })),
    dual:dual&&{
      active:dual.active,pending:dual.pending,waitReason:dual.waitReason,pausedAt:dual.pausedAt,
      materials:dual.materials,versions:dual.versions,
      second:{cursor:dual.second.cursor,pass:dual.second.pass,pausedAt:dual.second.pausedAt}
    },
    run: state.run,
    pass: first.pass,
    cursor: first.cursor,
    completedPasses: (first.pass ?? 1)-1,
    nextAt: dual?.nextAt??state.nextAt,
    current: state.chats[first.cursor]?.name,
    pending: state.pending,
    reviews: state.reviews,
    pausedAt: first.pausedAt,
    chats: state.chats.map(({id,name}) => ({
      id, name, threshold:first.history[id]?.threshold??checks?.[id]?.threshold, check:checks?.[id],
      second:dual?.second.checks[id],
      shared:dual?.shared[id]?queues(dual).map(q=>q.checks[id]).filter(c=>c?.shared!==undefined)
        .sort((a,b)=>b.at-a.at)[0]?.shared:undefined,
      entries:journal.filter(entry => entry.chatId===id).map(entry=>{
        const {at,source,threshold,campaign,version}=entry;
        const ref=postRef(entry);
        const url=ref&&links.get(ref);
        return {at,source,threshold,campaign,version,ref,postUrl:url&&validPostUrl(url,id)?url:undefined};
      })
    }))
  };
}

export type Report = ReturnType<typeof report>;

export function workerSocketOnline() {
  return new Promise<boolean>(resolve => {
    const socket = connect(socketName("worker"));
    socket.once("connect",()=>{ socket.destroy(); resolve(true); });
    socket.once("error",()=>resolve(false));
  });
}

// The scheduler replaces the state atomically, so readers see only complete snapshots.
export async function snapshot(workerOnlineCheck: () => Promise<boolean>) {
  const state:State|undefined=await readPublicationState();
  const raw=state?JSON.stringify(state):"";
  const pause=await pauseRequested();
  const pauseSecond=await pauseRequested(2);
  const pauseAll=await pauseRequested("all");
  const config=process.env.DATABASE_URL?await catalog():undefined;
  const pauses=Object.fromEntries(await Promise.all((config?.campaigns??[]).map(async c=>[c.id,await pauseRequested(c.id)])));
  const version=raw+pause+pauseSecond+pauseAll+(config?.revision??"")+JSON.stringify(pauses);
  const workerOnline=await workerOnlineCheck();
  const workerFailure = (await readWorkerStatus().catch(() => undefined))?.failure;
  const links=new Map<string,string>();
  if(config){
    const result=await db.query("SELECT ref,url FROM max26_post_link WHERE workspace=$1",[currentWorkspace()]);
    for(const row of result.rows) links.set(row.ref,row.url);
  }
  const activity=state?.autopost;
  const current=activity?.revision===config?.revision?activity:undefined;
  const auto=config?.autopost && await autoReport(config.autopost,
    !!current?.busy && workerOnline,current?.error,current?.retryAt,current?.paidRetries,current?.waitingForListing);
  return {
    version,
    value: state ? JSON.stringify({...report(state,config,links),pauses,pause,pauseSecond,pauseAll,workerOnline,workerFailure,auto}) : "null",
  };
}

async function follow() {
  let previous = "";
  let lastUpdate = 0;
  while (true) {
    const { version, value } = await snapshot(workerSocketOnline);
    if (version !== previous || Date.now()-lastUpdate >= 5000) {
      console.log(value);
      previous = version;
      lastUpdate = Date.now();
    }
    await sleep(1000);
  }
}

if (process.argv.includes("--follow")) {
  process.stdin.resume();
  process.stdin.on("end",()=>process.exit(0));
  await follow();
}
