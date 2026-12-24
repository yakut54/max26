import { spawnSync } from "node:child_process";
import { readFile } from "node:fs/promises";
import { loadMessage } from "./message.ts";

const rules=JSON.parse(await readFile("publication-rules.json","utf8"));
const payload=Buffer.from(JSON.stringify({rules,message:await loadMessage()})).toString("base64");
function docker(args:string[], input?:string){
  const result=spawnSync("docker",args,{input,stdio:[input?"pipe":"ignore","inherit","inherit"]});
  if(result.status!==0) throw Error("Docker command failed");
}
docker(["compose","exec","-T","browser","node","scripts/worker.ts","--enable"],payload);
docker(["compose","exec","-d","-T","browser","node","scripts/worker.ts"]);
