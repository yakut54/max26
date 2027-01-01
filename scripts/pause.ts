import type { Campaign, State } from "./scheduler/scheduler.ts";
import { logEvent } from "./events/event-store.ts";
import { errorLabel } from "./events/event-model.ts";
import { db } from "./db/catalog.ts";
import { readPause, readPublicationState, writePause } from "./db/state-store.ts";

type Scope=Campaign|"all";

export async function pauseRequested(id:Scope=1):Promise<boolean> {
  return readPause(String(id));
}

export async function change(action:string,id:Scope) {
  if(action!=="pause"&&action!=="resume") throw Error("Unknown action");
  const state:State|undefined=await readPublicationState();
  if(!state) throw Error("Publication state not found");
  if(id!==1&&!state.dual) throw Error("Dual mode inactive");
  if(id!=="all"&&await pauseRequested("all")) throw Error("Global pause is active");
  if(action==="resume"&&(state.pending||state.run?.status==="stopped")) throw Error("Review required");
  await writePause(String(id), action==="pause");
}

export async function runPause(action:string,id:Scope) {
  const context={scope:id==="all"?"system" as const:"mailing" as const,
    campaign:id==="all"?undefined:id,stage:"Управление"};
  try{
    await change(action,id);
    await logEvent({...context,level:"info",message:action==="pause"?"Запрошена пауза":"Запрошено продолжение"});
  }catch(error){
    await logEvent({...context,level:"error",message:"Команда отклонена",detail:errorLabel(error)});
    throw error;
  }
}

if(process.argv[1]?.endsWith("/pause.ts")){
  const scope=process.argv[3]??"1";
  if(scope!=="all"&&!/^[1-9]\d*$/.test(scope)) throw Error("Invalid scope");
  const id=scope==="all"?"all":Number(scope);
  try{
    await runPause(process.argv[2],id);
  }finally{await db.end();}
}
