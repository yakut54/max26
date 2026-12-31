import { readFile } from "node:fs/promises";
import { connect } from "node:net";
import { setTimeout as sleep } from "node:timers/promises";
import { journalFor, type State } from "./scheduler/scheduler.ts";
// Static import: a dynamic one would deadlock on the pause.ts <-> history.ts cycle.
import { pauseRequested } from "./pause.ts";
import { catalog, db, workspace } from "./db/catalog.ts";
import { postRef, validPostUrl } from "./max/post-ref.ts";
import { queue, queues } from "./scheduler/dual.ts";
import type { Catalog } from "./admin/admin-model.ts";
import { autoReport } from "./autopost/autopost-store.ts";
import { workerPath, type WorkerFailure } from "./scheduler/worker-status.ts";

export const statePath = "/profile/max26-publications-Y.json";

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

// The scheduler replaces the state atomically, so readers see only complete snapshots.
async function follow() {
  let previous = "";
  let lastUpdate = 0;
  while (true) {
    const raw = await readFile(statePath,"utf8").catch((error:NodeJS.ErrnoException)=>{
      if (error.code === "ENOENT") return "";
      throw error;
    });
    const pause=await pauseRequested();
    const pauseSecond=await pauseRequested(2);
    const pauseAll=await pauseRequested("all");
    const config=process.env.DATABASE_URL?await catalog():undefined;
    const pauses=Object.fromEntries(await Promise.all((config?.campaigns??[]).map(async c=>[c.id,await pauseRequested(c.id)])));
    const version=raw+pause+pauseSecond+pauseAll+config?.revision+JSON.stringify(pauses);
    if (version !== previous || Date.now()-lastUpdate >= 5000) {
      const workerOnline = await new Promise<boolean>(resolve => {
        const socket = connect("\0max26-worker-Y");
        socket.once("connect",()=>{ socket.destroy(); resolve(true); });
        socket.once("error",()=>resolve(false));
      });
      const workerFailure = await readFile(workerPath,"utf8")
        .then(raw => (JSON.parse(raw) as {failure?:WorkerFailure}).failure)
        .catch(() => undefined);
      const links=new Map<string,string>();
      if(config){
        const result=await db.query("SELECT ref,url FROM max26_post_link WHERE workspace=$1",[workspace]);
        for(const row of result.rows) links.set(row.ref,row.url);
      }
      const state:State|undefined=raw?JSON.parse(raw):undefined;
      const activity=state?.autopost;
      const current=activity?.revision===config?.revision?activity:undefined;
      const auto=config?.autopost && await autoReport(config.autopost,
        !!current?.busy && workerOnline,current?.error,current?.retryAt,current?.paidRetries,current?.waitingForListing);
      console.log(state ? JSON.stringify({...report(state,config,links),pauses,pause,pauseSecond,pauseAll,workerOnline,workerFailure,auto}) : "null");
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
