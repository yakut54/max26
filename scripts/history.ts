import { readFile } from "node:fs/promises";
import { setTimeout as sleep } from "node:timers/promises";
import { journalFor, type State } from "./scheduler.ts";
// Static import: a dynamic one would deadlock on the pause.ts <-> history.ts cycle.
import { pauseRequested } from "./pause.ts";

export const statePath = "/profile/max26-publications-Y.json";

export function report(state: State) {
  const journal = journalFor(state);
  return {
    run: state.run,
    pass: state.pass,
    cursor: state.cursor,
    completedPasses: (state.pass ?? 1)-1,
    nextAt: state.nextAt,
    current: state.chats[state.cursor]?.name,
    pending: state.pending,
    pausedAt: state.pausedAt,
    chats: state.chats.map(({id,name}) => ({
      id, name, threshold:state.history[id]?.threshold, check:state.checks?.[id],
      entries:journal.filter(entry => entry.chatId===id).map(({at,source,threshold})=>({at,source,threshold}))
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
    const version=raw+pause;
    if (version !== previous || Date.now()-lastUpdate >= 5000) {
      console.log(raw ? JSON.stringify({...report(JSON.parse(raw)),pause}) : "null");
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
