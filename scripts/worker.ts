import { spawn } from "node:child_process";
import { access } from "node:fs/promises";
import { createServer } from "node:net";
import { once } from "node:events";
import { setTimeout as sleep } from "node:timers/promises";
import { canRecover, canResumeBrowser, consecutiveFailures, failureLimit, forever, workWindow } from "./scheduler/recovery.ts";
import { randomUUID } from "node:crypto";
import type { WorkerFailure } from "./scheduler/worker-status.ts";
import { formatTime, type State } from "./scheduler/scheduler.ts";
import { catalog, seed, db } from "./db/catalog.ts";
import { currentWorkspace, LEGACY_WORKSPACE, socketName } from "./db/workspace.ts";
import { isStopped, readPublicationState, readWorkerStatus, saveWorkerStatus, setStopped } from "./db/state-store.ts";
import { autoHistory } from "./autopost/autopost-store.ts";
import { pauseRequested } from "./pause.ts";
import { logEvent } from "./events/event-store.ts";
import { errorLabel } from "./events/event-model.ts";

type Config={payload:string; end:number; startHour:number; stopHour:number; failures:number; continuous?:true; failure?:WorkerFailure};
const exists=(path:string)=>access(path).then(()=>true,()=>false);
const stopped=async()=>await exists("/tmp/max26-stop")||await isStopped();
async function state():Promise<State>{
  const current=await readPublicationState();
  if(!current) throw Error("Publication state not found");
  return current;
}
const decode=(payload:string)=>JSON.parse(Buffer.from(payload,"base64").toString("utf8"));
const browserReady=()=>fetch("http://127.0.0.1:9222/json/version",{signal:AbortSignal.timeout(3000)})
  .then(response=>response.ok,()=>false);
async function save(config:Config){
  await saveWorkerStatus(config);
}

async function recordFailure(config:Config, reason:WorkerFailure["reason"], retry:boolean, attempt?:string){
  const at=Date.now();
  const repeated=reason==="browser" && !attempt && config.failure?.reason==="browser";
  const incident=config.failure?.incident ?? attempt ?? randomUUID();
  config.failure={at:config.failure?.at ?? at,reason,incident,...(retry?{retryAt:at+15000}:{})};
  await save(config);
  if(!repeated || !retry){
    const reasonText={browser:"Chromium недоступен",timeout:"Истекло время ожидания MAX",
      killed:"Процесс завершён по SIGKILL",exit:"Процесс завершился с ошибкой"};
    await logEvent({scope:"system",level:retry?"warning":"error",stage:"Планировщик",message:reasonText[reason],
      detail:"Сбой "+incident+" · "+(reason==="browser" && !attempt?"Проверка доступности каждые 15 секунд":
        "Сбоев подряд "+config.failures+" из "+failureLimit+" · "+(retry?"Повтор через 15 секунд":"Планировщик остановлен"))});
  }
  console.error(formatTime(at),"Сбой планировщика",reason,config.failures);
}
// Managed campaigns use their own schedules.
function managedInput(payload:string){
  if(!process.env.DATABASE_URL) return false;
  const input=decode(payload);
  return !!(input.second||input.managed);
}
async function managedPayload(payload:string,current:State){
  const input=decode(payload);
  if(!process.env.DATABASE_URL||(!input.second&&!input.managed)) return payload;
  const account=currentWorkspace()===LEGACY_WORKSPACE?"Y":(await catalog())?.account;
  if(!account||input.rules.account!==account||input.rules.messagesBetweenPublications.min!==25||
    input.rules.messagesBetweenPublications.max!==25) throw Error("Invalid rules");
  if(input.second) await seed(current,input);
  if(!(await catalog())) throw Error("Missing campaign catalog");
  return Buffer.from(JSON.stringify({rules:input.rules,managed:true})).toString("base64");
}
async function canResumeAfterBrowserClose(current:State,config:Config) {
  if(!config.continuous || current.run?.status!=="stopped" ||
    current.pending || current.dual?.pending || await pauseRequested("all")) return false;
  if(canResumeBrowser(current,config.end,Date.now(),false)) return true;
  if(current.run.continuous && config.failure?.reason!=="exit" && config.failure?.reason!=="browser") return false;
  const result=await db.query(`SELECT message FROM max26_event WHERE workspace=$1 AND scope='system'
    AND stage='Процесс публикаций' ORDER BY at DESC LIMIT 1`,[currentWorkspace()]);
  if(result.rows[0]?.message!=="Вкладка или браузер закрыты") return false;
  const auto=(await catalog())?.autopost;
  if(!auto) return false;
  const pending=(await autoHistory(auto)).find(entry=>entry.state==="pending");
  return pending ? !!(pending.review || pending.preparation) : !current.autopost?.busy;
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
    const review=!!(current.pending && config.continuous && current.dual?.pending &&
      current.run?.continuous && !await pauseRequested("all"));
    const recoverable=review || canRecover(current,config.end,now) || await canResumeAfterBrowserClose(current,config);
    if(!recoverable||config.failures>=failureLimit){
      await logEvent({scope:"system",level:current.pending||config.failures>=failureLimit?"warning":"info",stage:"Планировщик",
        message:current.pending?"Нужна сверка незавершённой отправки":
          config.failures>=failureLimit?"Достигнут предел повторных запусков":"Выполнение завершено"});
      return;
    }
    if(!await browserReady()){
      // Wait for Chromium without spending the publication process retry budget.
      await recordFailure(config,"browser",true);
      await sleep(15000);
      continue;
    }
    if(config.failure) await logEvent({scope:"system",level:"info",stage:"Планировщик",
      message:"Chromium доступен. Повторный запуск",detail:"Сбой "+(config.failure.incident??"до обновления")});
    const attempt=config.failure?.incident ?? randomUUID();
    const child=spawn(process.execPath,["scripts/publications.ts","--live",...(review?["--reconcile"]:[])],{
      env:{...process.env,MAX26_DEADLINE:String(config.end),MAX26_ATTEMPT:attempt},stdio:["pipe","inherit","inherit"]
    });
    child.stdin.on("error",()=>{});
    child.stdin.end(config.payload);
    const [code,signal]=await once(child,"exit");
    if(config.failure && !(await readWorkerStatus())?.failure) delete config.failure;
    if(code===0){
      await logEvent({scope:"system",level:"info",stage:"Планировщик",message:"Процесс публикаций завершён штатно"});
      if(config.failures){
        config.failures=0;
        await save(config);
      }
      await sleep(1000);
      continue;
    }
    const latest=await state();
    const reason=code===76?"browser":code===75?"timeout":signal==="SIGKILL"?"killed":"exit";
    config.failures=consecutiveFailures(config.failures,current,latest);
    const retry=reason!=="exit" && config.failures<failureLimit &&
      (canRecover(latest,config.end,Date.now()) || reason==="browser" && config.continuous===true &&
        !await pauseRequested("all") && (latest.run?.browserFailure===true || !!latest.dual?.pending)) && !await stopped();
    await recordFailure(config,reason,retry,attempt);
    if(!retry) return;
    await sleep(15000);
  }
}

async function main(){
  const lock=createServer(socket=>socket.destroy());
  lock.listen(socketName("worker"));
  await once(lock,"listening");
  try {
    if(await stopped()){
      await setStopped(true);
      throw Error("Stopped");
    }
    if(process.argv.includes("--enable")){
      if(currentWorkspace()!==LEGACY_WORKSPACE) throw Error("Use account binding");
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
    const stored=await readWorkerStatus();
    if(stored){
      const config:Config=stored;
      const current=await state();
      config.payload=await managedPayload(config.payload,current);
      // A scheduler saved before the continuous mode changes to it on its first start.
      if(!config.continuous&&managedInput(config.payload)){
        config.continuous=true;
        config.end=forever;
        await save(config);
      }
      // A manual resume starts a new streak after the retry limit.
      if(process.argv.includes("--resume")&&config.failures>=failureLimit){
        const needsReview = current.pending && config.continuous && current.run?.status === "stopped";
        if(!needsReview && !canRecover(current,config.end,Date.now()) && !await canResumeAfterBrowserClose(current,config)) return;
        config.failures=0;
        await save(config);
      }
      await logEvent({scope:"system",level:"info",stage:"Планировщик",
        message:process.argv.includes("--resume")?"Запрошено продолжение":"Запуск планировщика"});
      await supervise(config);
      if(await stopped()) await logEvent({scope:"system",level:"warning",stage:"Планировщик",message:"Аварийная остановка"});
    }
  } finally {lock.close();await db.end()}
}
main().catch(async error=>{
  await logEvent({scope:"system",level:"error",stage:"Запуск планировщика",message:errorLabel(error)});
  console.error(formatTime(Date.now()),"Автозапуск остановлен");
  process.exitCode=1;
});
