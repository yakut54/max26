import { type State } from "../scheduler/scheduler.ts";

export const rules = {
  sendIntervalSeconds: {min:60,max:180},
  messagesBetweenPublications: {min:25,max:30}
};
export const initial = (): State => ({chats:[{id:"1",name:"A"},{id:"2",name:"A"}],history:{},cursor:0,nextAt:0});
