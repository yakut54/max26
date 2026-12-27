import { chromium, errors, type Page } from "playwright";
import { readFile, writeFile, rename, access } from "node:fs/promises";
import { createServer } from "node:net";
import { once } from "node:events";
import { randomInt } from "node:crypto";
import { statePath as file } from "./history.ts";
import { schedule, formatTime, journalFor, restorePublication, updateThresholds, type State, type Chat, type Publication, type Rules, type Campaign } from "./scheduler.ts";
import { migrate, scheduleDual, processChat, queue } from "./dual.ts";
import { checkCounts, enoughHistory } from "./dual-count.ts";
import { forever, workWindow } from "./recovery.ts";
import { history, continuous, changedHistory, countSincePublication, scanHistory, firstPublicationCount } from "./chat-history.ts";
import { pinnedLinkRestriction } from "./pinned-rules.ts";
import { pauseRequested } from "./pause.ts";
import { assertWritableChat } from "./read-only-sources.ts";
import { seed, catalog, material, saveCatalog } from "./catalog.ts";
import { inspect, needsDailyCheck, applyVerification } from "./verify.ts";
import { waitForChat, LoadingTimeout } from "./max-ready.ts";
import { captureLink } from "./post-link.ts";
import { scheduleIndependent } from "./independent.ts";
import { createAutopost } from "./autopost-run.ts";
import { compactAutopostTabs } from "./autopost-max.ts";
import { withAutopostLock } from "./autopost-store.ts";
import { destinations, permitted, type Catalog } from "./admin-model.ts";
import { logEvent } from "./event-store.ts";
import { errorLabel } from "./event-model.ts";

type Message = {text:string;html:string;image:{data:number[]};version:string;mime:string;filename:string;bold:number};
type Input = {
  managed?:boolean;
  rules: Rules & { dailyStartHour:number; dailyStopHour:number };
  message: Message;
  second?: Message;
};
const href = "https://max.ru/channel_gruzidogruzipereezdKrai";
const live = process.argv.includes("--live");
let end = 0;
let stopped = false;
let closing = false;
process.on("SIGTERM",()=>{closing=true;});
process.on("SIGINT",()=>{closing=true;});

// Emergency stop files and a termination request stop the scheduler, also while it is idle.
async function guard() {
  if(closing) throw Error("Scheduler shutdown");
  if (stopped || await access("/tmp/max26-stop").then(()=>true,()=>false) ||
      await access("/profile/max26-stop").then(()=>true,()=>false)) {
    stopped=true;
    throw Error("Emergency stop");
  }
}

async function check(page: Page) {
  await guard();
  if (new URL(page.url()).origin !== "https://web.max.ru" ||
      await page.locator('input[type=password],input[type=tel],iframe[src*="captcha" i]').first().isVisible() ||
      await page.getByText(/^(Log in|Sign in|Enter password|Scan QR code|CAPTCHA|Войти|Введите пароль)$/i).first().isVisible() ||
      (await page.getByRole("alert").allTextContents()).some(t => /limit|too many|restricted|try again|огранич|лимит|слишком много|попробуйте позже/i.test(t)))
    throw Error("MAX access interrupted");
}

async function run(page: Page, input: Input) {
  const {rules} = input;
  let message=input.message;
  const managed=!!process.env.DATABASE_URL&&!!(input.second||input.managed);
  const chats:Chat[] = [];
  if(!managed){
    const config=await catalog();
    if(!config) throw Error("Missing campaign catalog");
    for(const chat of config.chats.filter(permitted)){
      assertWritableChat(chat.name,chat.id);
      chats.push({id:chat.id,name:chat.name});
    }
    if(!chats.length) throw Error("No available chats");
  }
  const state:State = await readFile(file,"utf8").then(s=>JSON.parse(s)).catch((e:NodeJS.ErrnoException)=>{
    if(e.code!=="ENOENT") throw e;
    return {chats,history:{},cursor:0,nextAt:0};
  });
  if (state.pending || !managed&&state.chats.some(c=>!chats.some(x=>x.id===c.id&&x.name===c.name)))
    throw Error("Unresolved operation or changed list");
  for (const chat of chats) {
    if (!state.chats.some(existing=>existing.id===chat.id)) state.chats.push(chat);
  }
  if(state.dual&&!input.second&&!managed) throw Error("Dual configuration required");
  if(input.second){
    if(!input.message.version||!input.second.version||input.message.version===input.second.version||
      rules.messagesBetweenPublications.min!==25||rules.messagesBetweenPublications.max!==25)
      throw Error("Invalid dual configuration");
    migrate(state,input.message,input.second);
  }
  const main = page.getByRole("main");
  let settings:Catalog;
  const load=async()=>{
    const current=await catalog();
    if(!current) throw Error("Missing campaign catalog");
    settings=current;
    return current;
  };
  if(managed){
    if(input.second) await seed(state,JSON.parse(JSON.stringify(input)));
    const config=await load();
    if(!state.dual){
      const [first,second]=config.campaigns;
      if(!first||!second) throw Error("Missing initial campaigns");
      migrate(state,{...first,mime:""},{...second,mime:""});
    }
    const nav=page.getByRole("navigation");
    await nav.getByRole("button",{name:"Settings",exact:true}).click();
    await page.getByText(settings!.account,{exact:true}).waitFor();
    await nav.getByRole("button",{name:/^All/}).click();
    if (config.autopost) {
      await withAutopostLock(()=>compactAutopostTabs(page.context(),config.autopost!))
        .catch(()=>console.warn("Не удалось проверить служебные вкладки MAX."));
    }
  }
  const box = main.getByRole("textbox");
  const attachment = main.getByRole("button",{name:"Delete attachment"});
  let previous = new Set<string>();
  let stage="Открытие чата";
  async function prepare(chat: Chat, prior?: Publication, campaign:Campaign=1) {
    stage="Открытие чата";
    await check(page);
    const heading=page.locator("aside").getByRole("heading",{name:chat.name,exact:true});
    if(managed&&await heading.count()!==1){
      await page.goto("https://web.max.ru"+chat.id,{waitUntil:"domcontentloaded"});
    }else await heading.click();
    if(managed){
      const destination=settings.chats.find(c=>c.id===chat.id)!;
      try{
        stage="Проверка доступа";
        await main.getByRole("button",{name:/^Open .+'s profile$/}).first().waitFor();
        if(new URL(page.url()).pathname!==chat.id) return {reason:"wrong_chat"};
        if(needsDailyCheck(destination.check,Date.now())){
          stage="Проверка правил";
          const result=await inspect(page,destination);
          applyVerification(destination,result);
          await saveCatalog(settings);
          await logEvent({scope:"mailing",campaign,chatId:chat.id,chatName:chat.name,stage,
            level:permitted(destination)?"info":"warning",message:permitted(destination)?"Публикация разрешена":"Чат исключён из отправки",
            detail:result.reason});
          // The scheduler reloads the new revision before continuing.
          return {reason:"rules_checked"};
        }
      }catch(error){
        await logEvent({scope:"mailing",campaign,chatId:chat.id,chatName:chat.name,stage,level:"warning",message:errorLabel(error)});
        return {reason:"access_unknown"};
      }
    }
    await main.getByRole("button",{name:"Open "+chat.name+"'s profile",exact:true}).waitFor();
    if(new URL(page.url()).pathname!==chat.id) throw Error("Changed chat");
    stage="Проверка редактора";
    await box.waitFor();
    if (await attachment.count() || (await box.innerText()).trim()) return {reason:"draft"};
    if(!managed&&/https?:\/\//i.test(message.text)&&await pinnedLinkRestriction(main)) return {reason:"pinned_links"};
    if(!await box.isVisible()) return {reason:"editor"};
    stage="Загрузка истории";
    const bottom = main.getByRole("button",{name:/Scroll to.*end/i});
    if (await bottom.isVisible()) await bottom.click();
    await bottom.waitFor({state:"hidden"});
    if(managed){
      try{
        await waitForChat(page,chat.id);
      }catch(error){
        if(error instanceof LoadingTimeout||error instanceof errors.TimeoutError){
          await logEvent({scope:"mailing",campaign,chatId:chat.id,chatName:chat.name,stage,level:"warning",message:errorLabel(error)});
          return {reason:"access_unknown"};
        }
        throw error;
      }
    }
    stage="Подсчёт сообщений";
    const rows = await history(page);
    if(state.dual){
      const dual=state.dual;
      if(!continuous(rows)){
        const priorCheck=queue(dual,campaign).checks[chat.id];
        return {reason:"incomplete",count:priorCheck?.count,shared:priorCheck?.shared,gap:"unavailable" as const};
      }
      const confirmed=new Map<string,number>();
      for(const entry of journalFor(state)){
        if(entry.chatId===chat.id&&entry.at!=null) confirmed.set(entry.key,entry.at);
      }
      const scan=await scanHistory(page,rows,()=>check(page),current=>enoughHistory(dual,chat.id,campaign,current,confirmed),false);
      const result=checkCounts(dual,chat.id,campaign,scan.rows,Date.now(),scan.gap,confirmed);
      if(result.reason!=="ready") return result;
      const latest=await history(page);
      const changed=changedHistory(rows,latest);
      if(changed) return {...result,reason:changed,gap:changed==="incomplete"?"unavailable" as const:undefined};
      previous=new Set(latest.map(row=>row.key));
      return true;
    }
    if(!continuous(rows)) return {reason:"incomplete",count:prior?.counter ? prior.counter.baseline+prior.counter.keys.length : state.checks?.[chat.id]?.count,gap:"unavailable" as const};
    previous = new Set(rows.map(r=>r.key));
    if(!prior) {
      const threshold=rules.messagesBetweenPublications.max;
      const scan=await scanHistory(page,rows,()=>check(page),current=>firstPublicationCount(current)>=threshold);
      const last = scan.rows.findLast(r=>r.outgoing&&r.advertisement);
      if(!last) {
        const count=firstPublicationCount(scan.rows);
        if(count<threshold) return {reason:"threshold",count,threshold};
        const latest=await history(page);
        if(!continuous(latest)||latest.at(-1)?.key!==rows.at(-1)?.key) return {reason:"incomplete"};
        previous=new Set(latest.map(r=>r.key));
        return true;
      }
      restorePublication(state,chat.id,last.key,rules.messagesBetweenPublications);
      return {reason:"previous"};
    }
    const confirmedAt=journalFor(state).findLast(e=>e.chatId===chat.id&&e.key===prior.key)?.at;
    const counter = await countSincePublication(page,rows,prior,()=>check(page),confirmedAt,state.checks?.[chat.id]);
    if(!counter) return {reason:"newer_publication"};
    prior.counter=counter;
    const count=counter.baseline+counter.keys.length;
    if(count<prior.threshold) return {reason:"threshold",count,gap:counter.gap};
    previous = new Set((await history(page)).map(r=>r.key));
    return true;
  }
  async function send(chat: Chat, allowed:()=>boolean) {
    stage="Загрузка баннера";
    assertWritableChat(chat.name, chat.id, new URL(page.url()).pathname);
    await box.focus();
    await box.evaluate((e,material)=>{
      const d=new DataTransfer();
      d.items.add(new File([new Uint8Array(material.image.data)],material.filename??"image.webp",{type:material.mime??"image/webp"}));
      e.dispatchEvent(new ClipboardEvent("paste",{clipboardData:d,bubbles:true,cancelable:true}));
    },message);
    await attachment.waitFor();
    stage="Подготовка текста";
    await box.evaluate((e,m)=>{
      const d=new DataTransfer();
      d.setData("text/html",m.html);
      d.setData("text/plain",m.text);
      e.dispatchEvent(new ClipboardEvent("paste",{clipboardData:d,bubbles:true,cancelable:true}));
    },message);
    const read = () => box.evaluate(e=>{
      function walk(x:Node):string {
        if(x.nodeType===3) return x.textContent??"";
        if(x.nodeName==="BR") return "\n";
        return (x as HTMLElement).dataset?.lexicalEmoji??Array.from(x.childNodes).map(walk).join("");
      }
      return walk(e);
    });
    for(const [i,line] of message.text.split("\n").entries()){
      if(!line.endsWith(" ") || (await read()).split("\n")[i]?.endsWith(" ")) continue;
      await box.evaluate((e,i)=>{
        const r=document.createRange();
        r.setStartBefore(e.querySelectorAll("br")[i]);
        r.collapse(true);
        e.focus();
        const s=getSelection()!;
        s.removeAllRanges();
        s.addRange(r);
      },i);
      await page.keyboard.insertText(" ");
    }
    stage="Сверка черновика и получателя";
    await check(page);
    if(managed){
      await waitForChat(page,chat.id);
      await check(page);
      const latest=await catalog();
      const current=latest?.campaigns.find(item=>item.id===state.dual!.pending);
      if(!latest||current?.status!=="active"||current.version!==message.version||
        !destinations(latest,current).includes(chat.id)) throw Error("Destination or material changed during preparation");
    }
    if(!managed&&/https?:\/\//i.test(message.text)&&await pinnedLinkRestriction(main)) throw Error("Pinned link restriction changed");
    if(await read()!==message.text || await box.locator("strong,b").count()!==(message.bold??2) ||
       message.text.includes(href)&&await box.locator('a[href="'+href+'"]').count()!==1 || await attachment.count()!==1 ||
       new URL(page.url()).pathname!==chat.id || !allowed()) throw Error("Draft mismatch");
    stage="Нажатие кнопки отправки";
    await main.getByRole("button",{name:"Send message",exact:true}).click({timeout:Math.max(1,Math.min(3000,end-Date.now()))});
    stage="Подтверждение отправки";
    await attachment.waitFor({state:"hidden"});
    await check(page);
    const row=(await history(page)).find(r=>!previous.has(r.key)&&r.outgoing&&r.media&&r.bold===(message.bold??2)&&
      (!message.text.includes(href)||r.advertisement));
    if(!row) throw Error("Unconfirmed send");
    console.log(formatTime(Date.now()),"Confirmed",chat.name);
    return row.key;
  }
  async function save(state:State) {
    await writeFile(file+".tmp",JSON.stringify(state),{mode:0o600,flush:true});
    await rename(file+".tmp",file);
  }
  const adapter={
    log:logEvent,
    autopost:managed?createAutopost(page,state,settings!.account,save,check):undefined,
    async prepare(chat:Chat,id:Campaign){
      stage="Загрузка материала";
      try{
        if(managed){
          const post=await material(state.dual!.versions[id]).catch(error=>{
            if(error.message==="Материал не найден") return undefined;
            throw error;
          });
          if(!post) return {reason:"material_unavailable"};
          message={...post,image:post.image.toJSON(),filename:"banner."+post.mime.split("/")[1]};
          state.dual!.materials[post.version]={text:post.text,version:post.version,mime:post.mime};
        }else message=id===1?input.message:input.second!;
        const result=await prepare(chat,undefined,id);
        return result===true?{reason:"ready",count:25,shared:10,threshold:25}:result;
      }catch(error){
        await logEvent({scope:"mailing",campaign:id,chatId:chat.id,chatName:chat.name,stage,level:"error",message:errorLabel(error)});
        throw error;
      }
    },
    async send(chat:Chat,id:Campaign,allowed:()=>boolean){
      const context={scope:"mailing" as const,campaign:id,chatId:chat.id,chatName:chat.name};
      await logEvent({...context,level:"info",stage:"Отправка",message:"Начата подготовка публикации"});
      try{
        return await send(chat,allowed);
      }catch(error){
        await logEvent({...context,level:"error",stage,message:errorLabel(error),detail:"Нужна сверка в MAX"});
        throw error;
      }
    },
    afterConfirm:managed?async(chat:Chat,key:string)=>{
      const context={scope:"mailing" as const,campaign:state.dual!.active,chatId:chat.id,chatName:chat.name};
      await logEvent({...context,level:"info",stage:"Отправка",message:"MAX подтвердил публикацию"});
      const url=await captureLink(page,{chatId:chat.id,key}).catch(()=>undefined);
      if(!url) await logEvent({...context,level:"warning",stage:"Ссылка",message:"Пост вышел. MAX не вернул ссылку"});
    }:undefined,
    save,paused:pauseRequested,pausedAll:()=>pauseRequested("all")
  };
  if(!live){
    const first=process.argv.find(arg=>arg.startsWith("--first-send="));
    if(managed) throw Error("Use the managed scheduler");
    if(state.dual){
      const id=process.argv.includes("--campaign=2")?2:1;
      const chat=state.chats.find(c=>c.name===first?.slice(13));
      const q=queue(state.dual,id);
      if(!chat||q.history[chat.id]||state.run?.status!=="running"||q.pausedAt===undefined||
        Date.now()<(window?.start??0)||state.run.end!==end||state.pending)
        throw Error("Invalid first publication");
      if(!await processChat(state,rules,adapter,chat,id,end,Date.now,randomInt)) throw Error("Not ready");
      await save(state);
      if(!q.history[chat.id]) throw Error("Threshold not reached");
      return;
    }
    if(first){
      const chat=state.chats.find(c=>c.name===first.slice(13));
      if(!chat||state.history[chat.id]||state.pending||state.run?.status!=="running"||
        state.pausedAt===undefined||state.cursor!==0||Date.now()>=end||await pauseRequested())
        throw Error("Invalid first publication");
      if(await prepare(chat)!==true) throw Error("First publication not ready");
      state.pending=chat.id;
      await save(state);
      const key=await send(chat,()=>Date.now()<end);
      const publication={key,threshold:rules.messagesBetweenPublications.max};
      state.history[chat.id]=publication;
      const at=Date.now();
      state.journal??=[];
      state.journal.push({...publication,chatId:chat.id,at,source:"confirmed"});
      state.checks??={};
      state.checks[chat.id]={at,reason:"confirmed"};
      delete state.pending;
      await save(state);
      return;
    }
    const target=process.argv.find(arg=>arg.startsWith("--refresh-check="));
    if(target||process.argv.includes("--refresh-counts")){
      const targets=target?state.chats.filter(c=>c.name===target.slice(16)):state.chats;
      if(!targets.length||state.pending) throw Error("Invalid target");
      state.checks??={};
      for(const chat of targets){
        const prior=state.history[chat.id];
        const result=await prepare(chat,prior);
        state.checks[chat.id]={at:Date.now(),...(result===true?{reason:"ready",count:prior?.threshold??rules.messagesBetweenPublications.max,threshold:prior?.threshold??rules.messagesBetweenPublications.max}:result)};
        await save(state);
        console.log(chat.name,state.checks[chat.id]);
      }
      return;
    }
    for(const chat of chats) {
      console.log("Checking",chat.name);
      const result=await prepare(chat,state.history[chat.id]);
      console.log(result===true?"ready":result,chat.name);
    }
    return;
  }
  state.run = {status:"running",end,...(roundTheClock?{continuous:true as const}:{})};
  state.journal = journalFor(state);
  if(!state.dual) updateThresholds(state,rules.messagesBetweenPublications);
  await save(state);
  try {
    const clock={
      now:Date.now,
      draw:randomInt,
      // An idle wait still honours the emergency stop but leaves the MAX page alone.
      wait:async(ms:number,idle=false)=>{
        await new Promise(resolve=>setTimeout(resolve,Math.min(ms,1000)));
        if(idle) await guard(); else await check(page);
      }
    };
    if(managed){
      if(await scheduleIndependent(state,rules,adapter,end,clock,load)==="restart"){
        // The run stays open: the worker starts the next process at once.
        return;
      }
    }else if(state.dual){
      await scheduleDual(state,rules,adapter,end,clock);
    }else await schedule(state,rules,{prepare,send,save,pauseRequested},end,clock);
    state.run.status="finished";
  } catch (error) {
    if(state.pending || stopped || !closing && !(error instanceof errors.TimeoutError)) state.run.status="stopped";
    throw error;
  } finally {
    await save(state);
  }
}

const stdin:Buffer[]=[];
for await(const chunk of process.stdin) stdin.push(chunk);
const input:Input=JSON.parse(Buffer.from(Buffer.concat(stdin).toString("ascii"),"base64").toString("utf8"));
const now=Date.now();
// Managed campaigns follow their own schedules, so the managed scheduler works around the clock.
const roundTheClock=!!process.env.DATABASE_URL&&!!(input.second||input.managed);
// The legacy scheduler keeps the daily window of the account.
const window=roundTheClock?undefined:workWindow(now,input.rules.dailyStartHour,input.rules.dailyStopHour);
if(window) end=Math.min(window.end,Number(process.env.MAX26_DEADLINE??window.end));
else end=forever;
if(live && window && !(now>=window.start && now<end)) throw Error("Outside publication hours");
const lock=createServer(socket=>socket.destroy());
lock.listen("\0max26-publications-Y");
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
    await run(pages[0],input);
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
