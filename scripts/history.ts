import { readFile } from "node:fs/promises";
import { connect } from "node:net";
import { setTimeout as sleep } from "node:timers/promises";
import { journalFor, type State } from "./scheduler.ts";
// Static import: a dynamic one would deadlock on the pause.ts <-> history.ts cycle.
import { pauseRequested } from "./pause.ts";

export const statePath = "/profile/max26-publications-Y.json";

export function report(state: State) {
  const journal = journalFor(state);
  const dual=state.dual;
  const first=dual?.first??state;
  const checks=first.checks;
  return {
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
    pausedAt: first.pausedAt,
    chats: state.chats.map(({id,name}) => ({
      id, name, threshold:first.history[id]?.threshold??checks?.[id]?.threshold, check:checks?.[id],
      second:dual?.second.checks[id],
      shared:dual?.shared[id]?checks?.[id]?.shared??dual.second.checks[id]?.shared:undefined,
      entries:journal.filter(entry => entry.chatId===id).map(({at,source,threshold,campaign,version})=>({at,source,threshold,campaign,version}))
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
    const version=raw+pause+pauseSecond+pauseAll;
    if (version !== previous || Date.now()-lastUpdate >= 5000) {
      const workerOnline = await new Promise<boolean>(resolve => {
        const socket = connect("\0max26-worker-Y");
        socket.once("connect",()=>{ socket.destroy(); resolve(true); });
        socket.once("error",()=>resolve(false));
      });
      console.log(raw ? JSON.stringify({...report(JSON.parse(raw)),pause,pauseSecond,pauseAll,workerOnline}) : "null");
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
