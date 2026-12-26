import { readFile, rename, writeFile } from "node:fs/promises";
import { statePath } from "./history.ts";
import type { Campaign, State } from "./scheduler.ts";
type Scope=Campaign|"all";
const pausePath=(id:Scope)=>id===1?"/profile/max26-pause.json":"/profile/max26-pause-"+id+".json";

export async function pauseRequested(id:Scope=1):Promise<boolean> {
  const text=await readFile(pausePath(id),"utf8").catch((error:NodeJS.ErrnoException)=>{
    if(error.code==="ENOENT") return "false";
    throw error;
  });
  const paused:unknown=JSON.parse(text);
  if(typeof paused!=="boolean") throw Error("Invalid pause setting");
  return paused;
}

async function change(action:string,id:Scope) {
  if(action!=="pause"&&action!=="resume") throw Error("Unknown action");
  const state:State=JSON.parse(await readFile(statePath,"utf8"));
  if(id!==1&&!state.dual) throw Error("Dual mode inactive");
  if(id!=="all"&&await pauseRequested("all")) throw Error("Global pause is active");
  const path=pausePath(id);
  if(action==="resume"&&(state.pending||state.run?.status==="stopped")) throw Error("Review required");
  const temporary=path+"."+process.pid;
  await writeFile(temporary,JSON.stringify(action==="pause"),{mode:0o600,flush:true});
  await rename(temporary,path);
}

if(process.argv[1]?.endsWith("/pause.ts")){
  const scope=process.argv[3]??"1";
  if(scope!=="all"&&!/^[1-9]\d*$/.test(scope)) throw Error("Invalid scope");
  await change(process.argv[2],scope==="all"?"all":Number(scope));
}
