import { readFile, rename, writeFile } from "node:fs/promises";
import { statePath } from "./history.ts";
import type { State } from "./scheduler.ts";

import type { Campaign } from "./scheduler.ts";
const pausePath=(id:Campaign)=>id===1?"/profile/max26-pause.json":"/profile/max26-pause-2.json";

export async function pauseRequested(id:Campaign=1):Promise<boolean> {
  const text=await readFile(pausePath(id),"utf8").catch((error:NodeJS.ErrnoException)=>{
    if(error.code==="ENOENT") return "false";
    throw error;
  });
  const paused:unknown=JSON.parse(text);
  if(typeof paused!=="boolean") throw Error("Invalid pause setting");
  return paused;
}

async function change(action:string,id:Campaign) {
  if(action!=="pause"&&action!=="resume") throw Error("Unknown action");
  const state:State=JSON.parse(await readFile(statePath,"utf8"));
  if(id===2&&!state.dual) throw Error("Second campaign inactive");
  const path=pausePath(id);
  if(action==="resume"&&(state.pending||state.run?.status==="stopped")) throw Error("Review required");
  const temporary=path+"."+process.pid;
  await writeFile(temporary,JSON.stringify(action==="pause"),{mode:0o600,flush:true});
  await rename(temporary,path);
}

if(process.argv[1]?.endsWith("/pause.ts")) await change(process.argv[2],process.argv[3]==="2"?2:1);
