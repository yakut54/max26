import { createServer, type ServerResponse } from "node:http";
import { spawn, execFile } from "node:child_process";
import { promisify } from "node:util";
import { createInterface } from "node:readline";
import { readFile } from "node:fs/promises";
import { formatTime } from "./scheduler.ts";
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
const {totalChats, targets} = JSON.parse(await readFile("publication-rules.json","utf8"));
const names:string[] = JSON.parse(await readFile(targets,"utf8"));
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
      latest = snapshot && {...snapshot, totalChats, waiting: names.filter(name=>
        !snapshot.chats.some(chat=>chat.name.toLowerCase()===name.toLowerCase()))};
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
  } else if(req.method==="POST" && /^\/(pause|resume)(\/(2|all))?$/.test(req.url??"")){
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
      if(action==="resume"&&!latest.workerOnline) await execute("docker",["compose","exec","-d","-T","browser","node","scripts/worker.ts"],{timeout:10000,windowsHide:true});
      res.writeHead(204).end();
    } catch {
      res.writeHead(503).end();
    } finally {changing=false}
  } else if(req.method!=="GET"){
    res.writeHead(405).end();
  } else if (req.url==="/") {
    if(!await asset(res,"index.html",assetTypes[".html"]!,"no-store"))
      res.writeHead(503,{"Content-Type":"text/plain"}).end("Web build not found. Run: npm run build:web");
  } else if(req.url==="/events") {
    res.writeHead(200,{"Content-Type":"text/event-stream; charset=utf-8"});
    clients.add(res);
    res.on("close",()=>clients.delete(res));
    publish();
  } else if(req.url==="/banner/1"||req.url==="/banner/2"){
    const first=req.url==="/banner/1";
    const image=await readFile(first?"message/image.webp":"message/price.jpeg").catch(()=>null);
    if(!image) return res.writeHead(404).end();
    res.writeHead(200,{"Content-Type":first?"image/webp":"image/jpeg"}).end(image);
  } else if(/^\/banner\/[a-f0-9]{64}$/.test(req.url??"")){
    const version=req.url!.slice(8);
    const material=latest?.dual?.materials[version];
    if(!material) return res.writeHead(404).end();
    const image=await readFile("message/archive/"+version).catch(()=>null);
    if(!image) return res.writeHead(404).end();
    res.writeHead(200,{"Content-Type":material.mime}).end(image);
  } else {
    // Only fingerprinted files of the web build are reachable: the name cannot contain a path separator or query.
    const name=/^\/assets\/([\w.-]+)$/.exec(req.url??"")?.[1];
    const type=name?assetTypes[name.slice(name.lastIndexOf("."))]:undefined;
    if(name&&type&&await asset(res,"assets/"+name,type,"public, max-age=31536000, immutable")) return;
    res.writeHead(404).end();
  }
});
server.listen(port,host,()=>{
  console.log(formatTime(Date.now()),address);
  watch();
});
