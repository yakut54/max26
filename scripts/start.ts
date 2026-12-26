import { spawnSync } from "node:child_process";
import { readFile, mkdir, writeFile } from "node:fs/promises";
import { loadMessage } from "./message.ts";

const rules=JSON.parse(await readFile("publication-rules.json","utf8"));
const message=await loadMessage();
const second=process.argv.includes("--dual")?await loadMessage(2):undefined;
if(second){
  await mkdir("message/archive",{recursive:true});
  for(const material of [message,second]){
    await writeFile("message/archive/"+material.version,material.image,{flag:"wx"}).catch(error=>{
      if(error.code!=="EEXIST") throw error;
    });
  }
}
const payload=Buffer.from(JSON.stringify({rules,message,second})).toString("base64");
function docker(args:string[], input?:string){
  const result=spawnSync("docker",args,{input,stdio:[input?"pipe":"ignore","inherit","inherit"]});
  if(result.status!==0) throw Error("Docker command failed");
}
docker(["compose","exec","-T","browser","node","scripts/worker.ts","--enable"],payload);
docker(["compose","exec","-d","-T","browser","node","scripts/worker.ts"]);
