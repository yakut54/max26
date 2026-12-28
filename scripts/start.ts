import { spawnSync } from "node:child_process";
import { readFile } from "node:fs/promises";
import { loadMessage } from "./mailings/message.ts";

const rules=JSON.parse(await readFile("publication-rules.json","utf8"));
const dual=process.argv.includes("--dual");
const existing=spawnSync("docker",["compose","exec","-T","browser","node","--input-type=module","-e",
  "import {catalog,db} from './scripts/db/catalog.ts';try{console.log(await catalog()?'managed':'initial')}catch(error){if(error.code!=='42P01')throw error;console.log('initial')}finally{await db.end()}"],
  {encoding:"utf8"});
if(existing.status!==0) throw Error("Cannot check catalog");
const input=existing.stdout.trim()==="managed"?{rules,managed:true}:
  {rules,message:await loadMessage(),second:dual?await loadMessage(2):undefined};
const payload=Buffer.from(JSON.stringify(input)).toString("base64");
function docker(args:string[], input?:string){
  const result=spawnSync("docker",args,{input,stdio:[input?"pipe":"ignore","inherit","inherit"]});
  if(result.status!==0) throw Error("Docker command failed");
}
docker(["compose","exec","-T","browser","node","scripts/worker.ts","--enable"],payload);
docker(["compose","exec","-d","-T","browser","node","scripts/worker.ts"]);
