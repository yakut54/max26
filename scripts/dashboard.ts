import { createServer, type ServerResponse } from "node:http";
import { spawn, execFile } from "node:child_process";
import { promisify } from "node:util";
import { createInterface } from "node:readline";
import { readFile } from "node:fs/promises";
import { formatTime } from "./scheduler.ts";
import type { Report } from "./history.ts";

const host = "127.0.0.1";
const port = 8787;
const address = "http://"+host+":"+port;
const pagePath = new URL("./dashboard.html",import.meta.url);
const clients = new Set<ServerResponse>();
let latest: Report|null = null;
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
      latest = JSON.parse(line);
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
  } else if(req.method==="POST" && (req.url==="/pause"||req.url==="/resume")){
    if(req.headers.origin!==address||req.headers["x-max26-control"]!=="1"){
      return res.writeHead(403).end();
    }
    if(changing||!online||!latest||latest.run?.status==="stopped"||req.url==="/resume"&&latest.pending){
      return res.writeHead(409).end();
    }
    changing=true;
    try {
      await execute("docker",["compose","exec","-T","browser","node","scripts/pause.ts",req.url.slice(1)],{timeout:10000,windowsHide:true});
      res.writeHead(204).end();
    } catch {
      res.writeHead(503).end();
    } finally {changing=false}
  } else if(req.method!=="GET"){
    res.writeHead(405).end();
  } else if (req.url==="/") {
    const page=await readFile(pagePath).catch(()=>null);
    if(!page) return res.writeHead(503).end();
    res.writeHead(200,{"Content-Type":"text/html; charset=utf-8"}).end(page);
  } else if (req.url==="/events") {
    res.writeHead(200,{"Content-Type":"text/event-stream; charset=utf-8"});
    clients.add(res);
    res.on("close",()=>clients.delete(res));
    publish();
  } else res.writeHead(404).end();
});
server.listen(port,host,()=>{
  console.log(formatTime(Date.now()),address);
  watch();
});
