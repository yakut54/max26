import { createHash } from "node:crypto";
import type { Entry } from "./scheduler.ts";

export function postRef(entry:Pick<Entry,"chatId"|"key">){
  if(!/^\/-\d+$/.test(entry.chatId)||!/^-[0-9]{13}$/.test(entry.key)) return;
  return createHash("sha256").update(entry.chatId+"\n"+entry.key).digest("hex");
}

export function validPostUrl(url:string,chatId:string){
  const prefix="https://max.ru/c"+chatId+"/";
  return /^\/-\d+$/.test(chatId)&&url.startsWith(prefix)&&/^[A-Za-z0-9_-]+$/.test(url.slice(prefix.length));
}
