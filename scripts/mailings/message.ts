import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";

export async function loadMessage(campaign:1|2=1) {
  const caption=campaign===1?"caption.json":"price.json";
  const filename=campaign===1?"image.webp":"price.jpeg";
  const parts: {text:string; bold?:boolean; href?:string}[] = JSON.parse(await readFile(new URL("../../message/"+caption,import.meta.url),"utf8"));
  const image = await readFile(new URL("../../message/"+filename,import.meta.url));
  const text = parts.map(part => part.text).join("");
  const html = parts.map(part => {
    const value = part.text.replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;").replaceAll("\n","<br>");
    return part.bold ? `<b>${value}</b>` : part.href ? `<a href="${part.href}">${value}</a>` : value;
  }).join("");
  const mime=campaign===1?"image/webp":"image/jpeg";
  const version=createHash("sha256").update(html).update(image).digest("hex");
  return { text, html, image, mime, filename, version, bold:parts.filter(part=>part.bold).length };
}
