import { chromium, errors } from "playwright";
import { createServer } from "node:net";
import { once } from "node:events";
import { forever, workWindow } from "./scheduler/recovery.ts";
import { logEvent } from "./events/event-store.ts";
import { errorLabel } from "./events/event-model.ts";
import { type Input } from "./mailings/publication-editor.ts";
import { stopped, closing } from "./mailings/publication-guard.ts";
import { run } from "./mailings/publication-run.ts";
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
    const candidates=browser.contexts().flatMap(c=>c.pages()).filter(p=>p.url().startsWith("https://web.max.ru/")&&!new URL(p.url()).searchParams.has("start"));
    const pages=[];
    for(const page of candidates){
      if(!await page.evaluate(()=>globalThis.window.name.startsWith("max26-listings-"))) pages.push(page);
    }
    if(pages.length!==1) throw Error("Expected one MAX tab");
    pages[0].setDefaultTimeout(8000);
    await run(pages[0],input,end,window?.start??0,live);
  } finally { await browser.close(); }
} catch (error) {
  if(live) await logEvent({scope:"system",level:closing?"info":"error",stage:"Процесс публикаций",message:errorLabel(error)});
  if(error instanceof Error && error.name==="TimeoutError") console.error(error.message.split("\n").slice(0,3).join("\n"));
  if(error instanceof Error && /^(Unverified chat list|Invalid chat identity|Changed chat|MAX access interrupted)/.test(error.message)) console.error(error.message);
  console.error("Stopped. Check account, chat list and publication state.");
  process.exitCode=error instanceof errors.TimeoutError && !stopped ? 75 : 1;
} finally {
  lock.close();
}
