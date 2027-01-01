import { chromium, errors } from "playwright";
import { createServer } from "node:net";
import { once } from "node:events";
import { browserInterrupted, forever, workWindow } from "./scheduler/recovery.ts";
import { logEvent } from "./events/event-store.ts";
import { errorLabel } from "./events/event-model.ts";
import { type Input } from "./mailings/publication-editor.ts";
import { stopped, closing } from "./mailings/publication-guard.ts";
import { run } from "./mailings/publication-run.ts";
import { publicationTab } from "./mailings/publication-tab.ts";
import { socketName } from "./db/workspace.ts";

const live = process.argv.includes("--live");
const stdin:Buffer[]=[];
for await(const chunk of process.stdin) stdin.push(chunk);
const input:Input=JSON.parse(Buffer.from(Buffer.concat(stdin).toString("ascii"),"base64").toString("utf8"));
const now=Date.now();
// Managed campaigns follow their own schedules, so the managed scheduler works around the clock.
const roundTheClock=!!process.env.DATABASE_URL&&!!(input.second||input.managed);
// The legacy scheduler keeps the daily window of the account.
const window=roundTheClock?undefined:workWindow(now,input.rules.dailyStartHour,input.rules.dailyStopHour);
const end=window?Math.min(window.end,Number(process.env.MAX26_DEADLINE??window.end)):forever;
if(live && window && !(now>=window.start && now<end)) throw Error("Outside publication hours");
const lock=createServer(socket=>socket.destroy());
lock.listen(socketName("publications"));
await once(lock,"listening");
try {
  const browser=await chromium.connectOverCDP("http://127.0.0.1:9222");
  try {
    const {page,restored}=await publicationTab(browser,live && roundTheClock);
    if(restored) await logEvent({scope:"system",level:"info",stage:"Chromium",message:"Открыта вкладка рассылок"});
    page.once("crash",()=>void logEvent({scope:"system",level:"error",stage:"Chromium",message:"Сбой вкладки рассылок"}));
    page.once("close",()=>{
      if(!closing && browser.isConnected()) void logEvent({scope:"system",level:"warning",stage:"Chromium",message:"Закрыта вкладка рассылок"});
    });
    page.setDefaultTimeout(8000);
    await run(page,input,end,window?.start??0,live);
  } finally { await browser.close(); }
} catch (error) {
  if(live) await logEvent({scope:"system",level:closing?"info":"error",stage:"Процесс публикаций",message:errorLabel(error)});
  if(error instanceof Error && error.name==="TimeoutError") console.error(error.message.split("\n").slice(0,3).join("\n"));
  if(error instanceof Error && /^(Unverified chat list|Invalid chat identity|Changed chat|MAX access interrupted)/.test(error.message)) console.error(error.message);
  console.error("Stopped. Check account, chat list and publication state.");
  process.exitCode=!stopped && !closing && browserInterrupted(error) ? 76 :
    error instanceof errors.TimeoutError && !stopped ? 75 : 1;
} finally {
  lock.close();
}
