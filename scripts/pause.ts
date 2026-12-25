import { readFile, rename, writeFile } from "node:fs/promises";
import { statePath } from "./history.ts";
import type { State } from "./scheduler.ts";

const path="/profile/max26-pause.json";

export async function pauseRequested():Promise<boolean> {
  const text=await readFile(path,"utf8").catch((error:NodeJS.ErrnoException)=>{
    if(error.code==="ENOENT") return "false";
    throw error;
  });
  const paused:unknown=JSON.parse(text);
  if(typeof paused!=="boolean") throw Error("Invalid pause setting");
  return paused;
}

async function change(action:string) {
  if(action!=="pause"&&action!=="resume") throw Error("Unknown action");
  const state:State=JSON.parse(await readFile(statePath,"utf8"));
  if(action==="resume"&&(state.pending||state.run?.status==="stopped")) throw Error("Review required");
  const temporary=path+"."+process.pid;
  await writeFile(temporary,JSON.stringify(action==="pause"),{mode:0o600,flush:true});
  await rename(temporary,path);
}

if(process.argv[1]?.endsWith("/pause.ts")) await change(process.argv[2]);
