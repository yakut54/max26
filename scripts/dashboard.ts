import { createServer, type ServerResponse } from "node:http";
import { spawn, execFile } from "node:child_process";
import { promisify } from "node:util";
import { createInterface } from "node:readline";
import { readFile } from "node:fs/promises";
import { formatTime } from "./scheduler.ts";
import { channelNames, exportChannels } from "./channel-export.ts";
import type { Report } from "./history.ts";
import type { Report as PageReport } from "../web/src/dashboard/report.ts";

const host = "127.0.0.1";
const port = 8787;
const address = "http://"+host+":"+port;
const webRoot = new URL("../dist/web/",import.meta.url);
const assetTypes:Record<string,string> = {
  ".html":"text/html; charset=utf-8", ".js":"text/javascript; charset=utf-8", ".css":"text/css; charset=utf-8",
  ".svg":"image/svg+xml", ".png":"image/png", ".ico":"image/x-icon", ".woff2":"font/woff2", ".json":"application/json; charset=utf-8"
};
// The page declares the report shape it renders; this fails typecheck once the server output stops fitting it.
type PageAcceptsReport = Report extends PageReport ? true : never;
const pageAcceptsReport:PageAcceptsReport = true;

// Serves one file of the web build by its path relative to the build root. Returns false when the file is
// absent so the caller can pick the right status code.
async function asset(res:ServerResponse, path:string, type:string, cache:string) {
  const body=await readFile(new URL(path,webRoot)).catch(()=>null);
  if(!body) return false;
  res.writeHead(200,{"Content-Type":type,"Cache-Control":cache}).end(body);
  return true;
}
const clients = new Set<ServerResponse>();
let exportedRevision: number | undefined;
let exporting = false;
function syncChannels(config: NonNullable<PageReport["config"]>) {
  if (exporting || exportedRevision === config.revision) return;
  exporting = true;
  exportChannels(config.chats).then(() => {
    exportedRevision = config.revision;
  }).catch((error: NodeJS.ErrnoException) => {
    console.error(formatTime(Date.now()), "Ошибка выгрузки channels.json", error.code);
  }).finally(() => { exporting = false; });
}
let latest: PageReport|null = null;
let online = false;
let lastRead = 0;
let changing=false;
const execute=promisify(execFile);

function publish() {
  const data = "data: "+JSON.stringify({online,latest,lastRead})+"\n\n";
  for (const client of clients) client.write(data);
}

function watch() {
  const reader = spawn("docker",["compose","exec","-T","browser","node","scripts/history.ts","--follow"],
    {stdio:["pipe","pipe","ignore"], windowsHide:true});
  reader.stdin.on("error",()=>reader.kill());
  let heartbeat = Date.now();
  const lines = createInterface({input:reader.stdout});
  lines.on("line",line=>{
    try {
      const snapshot: Report|null = JSON.parse(line);
      const config = snapshot?.config;
      if (config) syncChannels(config);
      latest = snapshot && {...snapshot, totalChats: config ? channelNames(config.chats).length : snapshot.chats.length};
      lastRead = Date.now();
      heartbeat = lastRead;
      online = true;
      publish();
    } catch {
      reader.kill();
    }
  });
  const watchdog = setInterval(()=>{
    if (Date.now()-heartbeat > 20000) reader.kill();
  },20000);
  reader.on("error",()=>console.error(formatTime(Date.now()),"Docker недоступен"));
  reader.on("close",()=>{
    clearInterval(watchdog);
    online = false;
    publish();
    setTimeout(watch,5000);
  });
}

const server = createServer(async (req,res)=>{
  res.setHeader("Cache-Control","no-store");
  if (req.headers.host !== host+":"+port) {
    res.writeHead(403).end();
  } else if(req.method==="POST"&&req.url==="/admin"){
    if(req.headers.origin!==address||req.headers["x-max26-control"]!=="1") return res.writeHead(403).end();
    if(!latest?.config||!online) return res.writeHead(503).end();
    try{
      const chunks:Buffer[]=[];
      let size=0;
      for await(const chunk of req){
        size+=chunk.length;
        if(size>8*1024*1024) return res.writeHead(413).end();
        chunks.push(chunk);
      }
      const proc=spawn("docker",["compose","exec","-T","browser","node","scripts/admin.ts"],{windowsHide:true,timeout:60000});
      proc.stdin.on("error",()=>{});
      proc.stdin.end(Buffer.concat(chunks));
      let output="";
      proc.stdout.on("data",chunk=>{output+=chunk.toString()});
      proc.stderr.resume();
      proc.on("error",()=>res.writeHead(503).end());
      proc.on("close",code=>{
        if(!res.writableEnded) res.writeHead(code===0?200:503,{"Content-Type":"application/json"}).end(output);
      });
    }catch{res.writeHead(400).end()}
  } else if(req.method==="POST" && /^\/(pause|resume)(\/([1-9]\d*|all))?$/.test(req.url??"")){
    const [,action,campaign]=req.url!.split("/");
    if(req.headers.origin!==address||req.headers["x-max26-control"]!=="1"){
      return res.writeHead(403).end();
    }
    if(changing||!online||!latest||campaign&&!latest.dual||action==="resume"&&latest.pending||
      campaign!=="all"&&latest.pauseAll){
      return res.writeHead(409).end();
    }
    changing=true;
    try {
      await execute("docker",["compose","exec","-T","browser","node","scripts/pause.ts",action,campaign??"1"],{timeout:10000,windowsHide:true});
      if(action==="resume"&&!latest.workerOnline) await execute("docker",["compose","exec","-d","-T","browser","node","scripts/worker.ts","--resume"],{timeout:10000,windowsHide:true});
      res.writeHead(204).end();
    } catch {
      res.writeHead(503).end();
    } finally {changing=false}
  } else if(req.method!=="GET"){
    res.writeHead(405).end();
  } else if (req.url==="/") {
    if(!await asset(res,"index.html",assetTypes[".html"]!,"no-store"))
      res.writeHead(503,{"Content-Type":"text/plain"}).end("Web build not found. Run: npm run build:web");
  } else if(/^\/post\/[a-f0-9]{64}$/.test(req.url??"")){
    const ref=req.url!.slice(6);
    const chat=latest?.chats.find(item=>item.entries.some(entry=>entry.ref===ref));
    if(!chat) return res.writeHead(404).end();
    const entry=chat.entries.find(item=>item.ref===ref)!;
    const url=entry.postUrl??await execute("docker",["compose","exec","-T","browser","node","scripts/post-link.ts",ref],
      {windowsHide:true,timeout:60000,maxBuffer:4096}).then(result=>result.stdout.trim(),()=>"");
    const prefix="https://max.ru/c"+chat.id+"/";
    if(url.startsWith(prefix)&&/^[A-Za-z0-9_-]+$/.test(url.slice(prefix.length))){
      return res.writeHead(302,{Location:url,"Referrer-Policy":"no-referrer"}).end();
    }
    res.writeHead(404,{"Content-Type":"text/plain; charset=utf-8"}).end(
      "MAX не вернул ссылку на этот пост. Проверьте доступ к чату и повторите попытку.");
  } else if(req.url==="/events") {
    res.writeHead(200,{"Content-Type":"text/event-stream; charset=utf-8"});
    clients.add(res);
    res.on("close",()=>clients.delete(res));
    publish();
  } else if(req.url==="/banner/1"||req.url==="/banner/2"){
    if(latest?.config) return res.writeHead(404).end();
    const first=req.url==="/banner/1";
    const image=await readFile(first?"message/image.webp":"message/price.jpeg").catch(()=>null);
    if(!image) return res.writeHead(404).end();
    res.writeHead(200,{"Content-Type":first?"image/webp":"image/jpeg"}).end(image);
  } else if(/^\/banner\/[a-f0-9]{64}$/.test(req.url??"")){
    const version=req.url!.slice(8);
    if(latest?.config){
      if(!latest.config.campaigns.some(c=>c.version===version)) return res.writeHead(404).end();
      const image=await execute("docker",["compose","exec","-T","browser","node","scripts/admin.ts","image",version],
        {encoding:"buffer",windowsHide:true,maxBuffer:6000000,timeout:15000}).then(r=>r.stdout,()=>null);
      if(image?.length){
        const mime=image[0]===255?"image/jpeg":image[0]===137?"image/png":"image/webp";
        return res.writeHead(200,{"Content-Type":mime,"Cache-Control":"no-store"}).end(image);
      }
      return res.writeHead(404).end();
    }
    res.writeHead(404).end();
  } else {
    // Only fingerprinted files of the web build are reachable: the name cannot contain a path separator or query.
    const name=/^\/assets\/([\w.-]+)$/.exec(req.url??"")?.[1];
    const type=name?assetTypes[name.slice(name.lastIndexOf("."))]:undefined;
    if(name&&type&&await asset(res,"assets/"+name,type,"public, max-age=31536000, immutable")) return;
    res.writeHead(404).end();
  }
});
server.once("error",async (error:NodeJS.ErrnoException)=>{
  if(error.code==="EADDRINUSE"){
    const controller=new AbortController();
    const timer=setTimeout(()=>controller.abort(),3000);
    try{
      const response=await fetch(address+"/events",{signal:controller.signal});
      if(response.ok&&response.headers.get("content-type")?.startsWith("text/event-stream")){
        const reader=response.body!.getReader();
        const decoder=new TextDecoder();
        let data="";
        while(!data.includes("\n\n")){
          const {value,done}=await reader.read();
          if(done) break;
          data+=decoder.decode(value,{stream:true});
        }
        const event=JSON.parse(data.split("\n\n")[0].slice(6));
        if(typeof event.online==="boolean"&&typeof event.lastRead==="number"&&"latest" in event){
          console.log("Панель уже запущена. Обновите страницу "+address);
          return;
        }
      }
    }catch{
      // A different service may own the port.
    }finally{
      clearTimeout(timer);
      controller.abort();
    }
    console.error("Порт "+port+" занят. Проверьте, какая программа его использует.");
  }else console.error("Ошибка запуска панели",error.code);
  process.exitCode=1;
});
server.listen(port,host,()=>{
  console.log(formatTime(Date.now()),address);
  watch();
});
