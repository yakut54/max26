import { spawn } from "node:child_process";
import { readFile, writeFile, rename, access } from "node:fs/promises";
import { createServer } from "node:net";
import { once } from "node:events";
import { setTimeout as sleep } from "node:timers/promises";
import { statePath } from "./history.ts";
import { canRecover, workWindow } from "./recovery.ts";
import { formatTime, type State } from "./scheduler.ts";

const configPath="/profile/max26-worker.json";
const stopPath="/profile/max26-stop";
type Config={payload:string; end:number; startHour:number; stopHour:number; failures:number};
const exists=(path:string)=>access(path).then(()=>true,()=>false);
const stopped=async()=>await exists(stopPath)||await exists("/tmp/max26-stop");
const state=async():Promise<State>=>JSON.parse(await readFile(statePath,"utf8"));
async function save(config:Config){
  await writeFile(configPath+".tmp",JSON.stringify(config),{mode:0o600,flush:true});
  await rename(configPath+".tmp",configPath);
}
async function supervise(config:Config) {
  while(!await stopped()){
    const now=Date.now();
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
    const current=await state();
    if(!canRecover(current,config.end,now)||config.failures>=3) return;
    if(!await fetch("http://127.0.0.1:9222/json/version",{signal:AbortSignal.timeout(3000)}).then(r=>r.ok,()=>false)){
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
      if(input.rules.account!=="Y"||!input.message.image.data.length) throw Error("Invalid payload");
      const {dailyStartHour:startHour,dailyStopHour:stopHour}=input.rules;
      const current=await state();
      if(current.pending||current.run?.status==="stopped") throw Error("Unconfirmed publication or stopped run");
      if(current.dual&&!input.second) throw Error("Dual configuration required");
      if(input.second&&(!input.second.image?.data?.length||!input.second.text||!input.second.version||
        input.message.version===input.second.version||input.rules.messagesBetweenPublications.min!==25||
        input.rules.messagesBetweenPublications.max!==25)) throw Error("Invalid second campaign");
      const {start,end}=workWindow(Date.now(),startHour,stopHour);
      await save({payload,end,startHour,stopHour,failures:0});
      console.log("Начало",formatTime(start),"Остановка",formatTime(end));
      return;
    }
    if(await exists(configPath)) await supervise(JSON.parse(await readFile(configPath,"utf8")));
  } finally {lock.close()}
}
main().catch(()=>{console.error(formatTime(Date.now()),"Автозапуск остановлен");process.exitCode=1});
