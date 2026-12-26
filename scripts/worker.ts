import { spawn } from "node:child_process";
import { readFile, writeFile, rename, access } from "node:fs/promises";
import { createServer } from "node:net";
import { once } from "node:events";
import { setTimeout as sleep } from "node:timers/promises";
import { statePath } from "./history.ts";
import { canRecover, forever, workWindow } from "./recovery.ts";
import { formatTime, type State } from "./scheduler.ts";
import { catalog, seed, db } from "./catalog.ts";

const configPath="/profile/max26-worker.json";
const stopPath="/profile/max26-stop";
type Config={payload:string; end:number; startHour:number; stopHour:number; failures:number; continuous?:true};
const exists=(path:string)=>access(path).then(()=>true,()=>false);
const stopped=async()=>await exists(stopPath)||await exists("/tmp/max26-stop");
const state=async():Promise<State>=>JSON.parse(await readFile(statePath,"utf8"));
const decode=(payload:string)=>JSON.parse(Buffer.from(payload,"base64").toString("utf8"));
const browserReady=()=>fetch("http://127.0.0.1:9222/json/version",{signal:AbortSignal.timeout(3000)})
  .then(response=>response.ok,()=>false);
async function save(config:Config){
  await writeFile(configPath+".tmp",JSON.stringify(config),{mode:0o600,flush:true});
  await rename(configPath+".tmp",configPath);
}
// True for the managed scheduler. Its campaigns carry their own schedules, so it works around the clock
// instead of the daily window of the account.
function managedInput(payload:string){
  if(!process.env.DATABASE_URL) return false;
  const input=decode(payload);
  return !!(input.second||input.managed);
}
async function managedPayload(payload:string,current:State){
  const input=decode(payload);
  if(!process.env.DATABASE_URL||(!input.second&&!input.managed)) return payload;
  if(input.rules.account!=="Y"||input.rules.messagesBetweenPublications.min!==25||
    input.rules.messagesBetweenPublications.max!==25) throw Error("Invalid rules");
  if(input.second) await seed(current,input);
  if(!(await catalog())) throw Error("Missing campaign catalog");
  return Buffer.from(JSON.stringify({rules:input.rules,managed:true})).toString("base64");
}
async function supervise(config:Config) {
  while(!await stopped()){
    const now=Date.now();
    if(!config.continuous){
      // The legacy scheduler keeps the daily window of the account.
      const window=workWindow(now,config.startHour,config.stopHour);
      if(now<window.start){
        await sleep(Math.min(window.start-now,5000));
        continue;
      }
      if(config.end!==window.end){
        config.end=window.end;
        config.failures=0;
        await save(config);
      }
    }
    const current=await state();
    if(!canRecover(current,config.end,now)||config.failures>=3) return;
    if(!await browserReady()){
      config.failures++;
      await save(config);
      await sleep(15000);
      continue;
    }
    const child=spawn(process.execPath,["scripts/publications.ts","--live"],{
      env:{...process.env,MAX26_DEADLINE:String(config.end)},stdio:["pipe","inherit","inherit"]
    });
    child.stdin.on("error",()=>{});
    child.stdin.end(config.payload);
    const [code,signal]=await once(child,"exit");
    if(code===0){
      await sleep(1000);
      continue;
    }
    if(code!==75 && signal!=="SIGKILL") return;
    config.failures++;
    await save(config);
    console.log(formatTime(Date.now()),"Восстановление",config.failures);
    await sleep(15000);
  }
}

async function main(){
  const lock=createServer(socket=>socket.destroy());
  lock.listen("\0max26-worker-Y");
  await once(lock,"listening");
  try {
    if(await stopped()) throw Error("Stopped");
    if(process.argv.includes("--enable")){
      const chunks:Buffer[]=[];
      for await(const chunk of process.stdin) chunks.push(chunk);
      const payload=Buffer.concat(chunks).toString("ascii").trim();
      const input=JSON.parse(Buffer.from(payload,"base64").toString("utf8"));
      if(input.rules.account!=="Y"||!input.managed&&!input.message?.image?.data?.length) throw Error("Invalid payload");
      const {dailyStartHour:startHour,dailyStopHour:stopHour}=input.rules;
      const current=await state();
      if(current.pending||current.run?.status==="stopped") throw Error("Unconfirmed publication or stopped run");
      if(current.dual&&!input.second&&!input.managed) throw Error("Dual configuration required");
      if(input.second&&(!input.second.image?.data?.length||!input.second.text||!input.second.version||
        input.message.version===input.second.version||input.rules.messagesBetweenPublications.min!==25||
        input.rules.messagesBetweenPublications.max!==25)) throw Error("Invalid second campaign");
      const managed=managedInput(payload);
      const {start,end}=workWindow(Date.now(),startHour,stopHour);
      await save({payload:await managedPayload(payload,current),end:managed?forever:end,startHour,stopHour,failures:0,
        ...(managed?{continuous:true as const}:{})});
      console.log(managed?"Круглосуточно":"Начало "+formatTime(start)+" Остановка "+formatTime(end));
      return;
    }
    if(await exists(configPath)){
      const config:Config=JSON.parse(await readFile(configPath,"utf8"));
      const current=await state();
      config.payload=await managedPayload(config.payload,current);
      // A scheduler saved before the continuous mode changes to it on its first start.
      if(!config.continuous&&managedInput(config.payload)){
        config.continuous=true;
        config.end=forever;
        await save(config);
      }
      // Only a manual resume may reset the retry budget after the browser has recovered.
      if(process.argv.includes("--resume")&&config.failures>=3){
        if(!canRecover(current,config.end,Date.now())||!await browserReady()) return;
        config.failures=0;
        await save(config);
      }
      await supervise(config);
    }
  } finally {lock.close();await db.end()}
}
main().catch(()=>{console.error(formatTime(Date.now()),"Автозапуск остановлен");process.exitCode=1});
