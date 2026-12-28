import { migrate, type Adapter } from "../scheduler/dual.ts";
import { scheduleIndependent } from "../scheduler/independent.ts";
import { type Catalog, type Mailing } from "../admin/admin-model.ts";
import type { State } from "../scheduler/scheduler.ts";

export const rules={sendIntervalSeconds:{min:60,max:180},
  messagesBetweenPublications:{min:25,max:25}};
export function fixture(){
  let now=0;
  const clock:{now:()=>number;wait:(ms:number,idle?:boolean)=>Promise<void>;draw:(min:number)=>number}={now:()=>now,wait:async(ms:number)=>{now+=ms},draw:(min:number)=>min}
  const item:Mailing={id:1,name:"one",text:"test",version:"a",min:1,max:3,targets:["/-1"],muted:[],status:"active"};
  const config:Catalog={account:"Y",revision:1,campaigns:[item,{...item,id:2,name:"two",version:"b",min:120,max:120}],
    chats:[{name:"one",id:"/-1",url:"https://web.max.ru/-1",approved:true,disabled:false,archived:false,
      check:{at:0,status:"existing",reason:"",description:"",pins:[],incomplete:true}}]};
  const state:State={chats:[],cursor:0,nextAt:0,history:{}};
  const dual=migrate(state,{...item,mime:"image/jpeg"},{...config.campaigns[1],mime:"image/jpeg"});
  const sent:number[][]=[];
  const adapter:Adapter={
    paused:async()=>false,save:async()=>{},
    prepare:async()=>({reason:"ready",count:25,shared:10}),
    send:async(_,id)=>{sent.push([id,now]);return String(sent.length)}
  };
  const run=(end:number)=>scheduleIndependent(state,rules,adapter,end,clock,async()=>config);
  return {dual,state,config,item,clock,adapter,sent,run};
}
