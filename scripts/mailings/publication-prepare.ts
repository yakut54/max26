import { errors } from "playwright";
import { journalFor, restorePublication, type Chat, type Publication, type Campaign } from "../scheduler/scheduler.ts";
import { queue } from "../scheduler/dual.ts";
import { checkCounts, enoughHistory } from "../scheduler/dual-count.ts";
import { history, continuous, changedHistory, countSincePublication, scanHistory, firstPublicationCount } from "../max/chat-history.ts";
import { pinnedLinkRestriction } from "../max/pinned-rules.ts";
import { saveCatalog } from "../db/catalog.ts";
import { inspect } from "../max/verify.ts";
import { needsDailyCheck, applyVerification } from "../max/chat-rules.ts";
import { waitForChat, LoadingTimeout } from "../max/max-ready.ts";
import { permitted } from "../admin/admin-model.ts";
import { logEvent } from "../events/event-store.ts";
import { errorLabel } from "../events/event-model.ts";
import { check } from "./publication-guard.ts";
import { type Editor } from "./publication-editor.ts";

export async function prepare(editor: Editor, chat: Chat, prior?: Publication, campaign:Campaign=1) {
  const {page, state, managed, rules, message} = editor;
  const main = page.getByRole("main");
  const box = main.getByRole("textbox");
  const attachment = main.getByRole("button",{name:"Delete attachment"});
  editor.stage="Открытие чата";
  await check(page);
  const heading=page.locator("aside").getByRole("heading",{name:chat.name,exact:true});
  if(managed&&await heading.count()!==1){
    await page.goto("https://web.max.ru"+chat.id,{waitUntil:"domcontentloaded"});
  }else await heading.click();
  if(managed){
    const destination=editor.settings().chats.find(c=>c.id===chat.id)!;
    try{
      editor.stage="Проверка доступа";
      await main.getByRole("button",{name:/^Open .+'s profile$/}).first().waitFor();
      if(new URL(page.url()).pathname!==chat.id) return {reason:"wrong_chat"};
      if(needsDailyCheck(destination.check,Date.now())){
        editor.stage="Проверка правил";
        const result=await inspect(page,destination);
        applyVerification(destination,result);
        await saveCatalog(editor.settings());
        await logEvent({scope:"mailing",campaign,chatId:chat.id,chatName:chat.name,stage:editor.stage,
          level:permitted(destination)?"info":"warning",message:permitted(destination)?"Публикация разрешена":"Чат исключён из отправки",
          detail:result.reason});
        // The scheduler reloads the new revision before continuing.
        return {reason:"rules_checked"};
      }
    }catch(error){
      await logEvent({scope:"mailing",campaign,chatId:chat.id,chatName:chat.name,stage:editor.stage,level:"warning",message:errorLabel(error)});
      return {reason:"access_unknown"};
    }
  }
  await main.getByRole("button",{name:"Open "+chat.name+"'s profile",exact:true}).waitFor();
  if(new URL(page.url()).pathname!==chat.id) throw Error("Changed chat");
  editor.stage="Проверка редактора";
  await box.waitFor();
  if (await attachment.count() || (await box.innerText()).trim()) return {reason:"draft"};
  if(!managed&&/https?:\/\//i.test(message.text)&&await pinnedLinkRestriction(main)) return {reason:"pinned_links"};
  if(!await box.isVisible()) return {reason:"editor"};
  editor.stage="Загрузка истории";
  const bottom = main.getByRole("button",{name:/Scroll to.*end/i});
  if (await bottom.isVisible()) await bottom.click();
  await bottom.waitFor({state:"hidden"});
  if(managed){
    try{
      await waitForChat(page,chat.id);
    }catch(error){
      if(error instanceof LoadingTimeout||error instanceof errors.TimeoutError){
        await logEvent({scope:"mailing",campaign,chatId:chat.id,chatName:chat.name,stage:editor.stage,level:"warning",message:errorLabel(error)});
        return {reason:"access_unknown"};
      }
      throw error;
    }
  }
  editor.stage="Подсчёт сообщений";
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
    editor.previous=new Set(latest.map(row=>row.key));
    return true;
  }
  if(!continuous(rows)) return {reason:"incomplete",count:prior?.counter ? prior.counter.baseline+prior.counter.keys.length : state.checks?.[chat.id]?.count,gap:"unavailable" as const};
  editor.previous = new Set(rows.map(r=>r.key));
  if(!prior) {
    const threshold=rules.messagesBetweenPublications.max;
    const scan=await scanHistory(page,rows,()=>check(page),current=>firstPublicationCount(current)>=threshold);
    const last = scan.rows.findLast(r=>r.outgoing&&r.advertisement);
    if(!last) {
      const count=firstPublicationCount(scan.rows);
      if(count<threshold) return {reason:"threshold",count,threshold};
      const latest=await history(page);
      if(!continuous(latest)||latest.at(-1)?.key!==rows.at(-1)?.key) return {reason:"incomplete"};
      editor.previous=new Set(latest.map(r=>r.key));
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
  editor.previous = new Set((await history(page)).map(r=>r.key));
  return true;
}
