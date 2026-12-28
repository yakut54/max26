import type { State } from "../scheduler/scheduler.ts";

export const rules={
  sendIntervalSeconds:{min:60,max:180},
  messagesBetweenPublications:{min:25,max:25}
};
export const first={version:"a",text:"first",mime:"image/webp"};
export const second={version:"b",text:"second",mime:"image/jpeg"};
export const state=():State=>({
  chats:Array.from({length:19},(_,i)=>({id:String(i),name:"chat "+i})),
  history:{},cursor:0,nextAt:0
});
