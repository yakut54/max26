import { readFile } from "node:fs/promises";
export async function loadMessage() {
  const parts: {text:string; bold?:boolean; href?:string}[] = JSON.parse(await readFile(new URL("../message/caption.json",import.meta.url),"utf8"));
  const image = await readFile(new URL("../message/image.webp",import.meta.url));
  const text = parts.map(part => part.text).join("");
  const html = parts.map(part => {
    const value = part.text.replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;").replaceAll("\n","<br>");
    return part.bold ? `<b>${value}</b>` : part.href ? `<a href="${part.href}">${value}</a>` : value;
  }).join("");
  return { text, html, image };
}
