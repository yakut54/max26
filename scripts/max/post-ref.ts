import { createHash } from "node:crypto";
import type { Entry } from "../scheduler/scheduler.ts";
import { channel, channelUrl } from "../autopost/autopost-model.ts";

export function postRef(entry:Pick<Entry,"chatId"|"key">){
  if(!/^\/-\d+$/.test(entry.chatId)||!/^-[0-9]{13}$/.test(entry.key)) return;
  return createHash("sha256").update(entry.chatId+"\n"+entry.key).digest("hex");
}

export function validPostUrl(url:string,chatId:string){
  if(chatId===channel && url.startsWith(channelUrl+"/"))
    return /^[A-Za-z0-9_-]{11}$/.test(url.slice(channelUrl.length+1));
  const prefix="https://max.ru/c"+chatId+"/";
  return /^\/-\d+$/.test(chatId)&&url.startsWith(prefix)&&/^[A-Za-z0-9_-]+$/.test(url.slice(prefix.length));
}

export function originalMessageUrl(chatId:string,key:string) {
  if (!/^\/-\d+$/.test(chatId) || !/^[1-9]\d{0,19}$/.test(key)) return;
  const id = BigInt(key);
  if (id > 0xffffffffffffffffn) return;
  const bytes = Buffer.alloc(8);
  bytes.writeBigUInt64BE(id);
  return "https://max.ru/c" + chatId + "/" + bytes.toString("base64url");
}
