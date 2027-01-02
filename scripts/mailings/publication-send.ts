import { formatTime, type Chat } from "../scheduler/scheduler.ts";
import { findMailingReceipt } from "./receipt.ts";
import { logEvent } from "../events/event-store.ts";
import { pinnedLinkRestriction } from "../max/pinned-rules.ts";
import { assertWritableChat } from "../max/read-only-sources.ts";
import { catalog } from "../db/catalog.ts";
import { waitForChat } from "../max/max-ready.ts";
import { waitForDom } from "../max/dom-events.ts";
import { editorText } from "../max/max-editor.ts";
import { destinations } from "../admin/admin-model.ts";
import { bannerVersions, dailyBannerVersion } from "../admin/banners.ts";
import { check } from "./publication-guard.ts";
import { assertAccount } from "../max/account.ts";
import { type Editor, href } from "./publication-editor.ts";

export async function send(editor: Editor, chat: Chat, allowed:()=>boolean) {
  const {page, state, managed, message, end} = editor;
  const main = page.getByRole("main");
  const box = main.getByRole("textbox");
  const attachment = main.getByRole("button",{name:"Delete attachment"});
  const sendButton = main.getByRole("button",{name:"Send message",exact:true});
  editor.stage="Загрузка баннера";
  if (managed) await assertAccount(page.context(), editor.settings().account);
  assertWritableChat(chat.name, chat.id, new URL(page.url()).pathname);
  await box.focus();
  await box.evaluate((e,material)=>{
    const d=new DataTransfer();
    d.items.add(new File([new Uint8Array(material.image.data)],material.filename??"image.webp",{type:material.mime??"image/webp"}));
    e.dispatchEvent(new ClipboardEvent("paste",{clipboardData:d,bubbles:true,cancelable:true}));
  },message);
  await waitForDom(main,async()=>await attachment.count()===1?true:undefined,{timeout:4000});
  editor.stage="Подготовка текста";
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
  await waitForDom(main, async () => {
    if (new URL(page.url()).pathname!==chat.id) throw Error("Changed chat");
    const text = await read();
    if (text.trim() && await sendButton.isVisible()) return text;
  }, { quiet:250, timeout:4000 });
  editor.stage="Сверка черновика и получателя";
  await check(page);
  if(managed){
    await waitForChat(page,chat.id);
    await check(page);
    const latest=await catalog();
    const current=latest?.campaigns.find(item=>item.id===state.dual!.pending);
    if(!latest||current?.status!=="active"||!bannerVersions(current).includes(message.version)||
      (current.bannerMode==="daily" && dailyBannerVersion(current,Date.now())!==message.version)||
      !destinations(latest,current).includes(chat.id)) throw Error("Destination or material changed during preparation");
  }
  if(!managed&&/https?:\/\//i.test(message.text)&&await pinnedLinkRestriction(main)) throw Error("Pinned link restriction changed");
  await waitForDom(main, async()=>{
    if(new URL(page.url()).pathname!==chat.id || !allowed()) throw Error("Draft mismatch");
    const bold=await box.locator("strong,b").evaluateAll(nodes=>nodes.filter(node=>node.textContent?.trim()).length);
    if(editorText(await read())!==editorText(message.text) || bold!==(message.bold??2) ||
       message.text.includes(href)&&await box.locator('a[href="'+href+'"]').count()!==1 ||
       await attachment.count()!==1 || !await sendButton.isEnabled()) return;
    return true;
  },{quiet:250,timeout:4000});
  if(new URL(page.url()).pathname!==chat.id || !allowed()) throw Error("Draft mismatch");
  editor.stage="Нажатие кнопки отправки";
  const startedAt=Date.now();
  await sendButton.click({timeout:Math.max(1,Math.min(3000,end-Date.now()))});
  editor.stage="Подтверждение отправки";
  const event={scope:"mailing" as const,stage:editor.stage,level:"info" as const,
    chatId:chat.id,chatName:chat.name,campaign:state.dual?.pending};
  await logEvent({...event,message:"Нажата кнопка «Отправить»"});
  const row=await findMailingReceipt(page,chat.id,message,startedAt,editor.previous);
  await logEvent({...event,message:"Пост найден в истории MAX",detail:formatTime(row.at)});
  console.log(formatTime(Date.now()),"Confirmed",chat.name);
  return row.key;
}
