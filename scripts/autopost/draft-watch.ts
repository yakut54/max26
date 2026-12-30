import type { Page } from "playwright";
import { logEvent } from "../events/event-store.ts";
import { formatTime, type State } from "../scheduler/scheduler.ts";
import type { Autopost } from "./autopost-model.ts";
import { isDraftError, waitForClearEditor } from "./draft-recovery.ts";

export function watchDraft(page: Page, state: State, save: (state: State) => Promise<void>) {
  let recovery: {activity:State["autopost"]; clear:boolean}|undefined;
  return async (config: Autopost, revision:number, retryAt:number, now:number) => {
    const activity=state.autopost;
    if(!activity || now>=retryAt || !isDraftError(activity.error)) return;
    if(recovery?.activity!==activity){
      const watch={activity,clear:false};
      recovery=watch;
      void waitForClearEditor(page.context(),config.target.id,retryAt-now)
        .then(clear=>{watch.clear=clear;}).catch(()=>{watch.clear=false;});
    }
    if(recovery.clear){
      recovery=undefined;
      state.autopost={...activity,revision,busy:false,error:undefined};
      await save(state);
      await logEvent({scope:"auto",chatId:config.target.id,chatName:config.target.name,
        level:"info",stage:"Проверка редактора",message:"Черновик отсутствует",
        detail:"Следующая попытка "+formatTime(retryAt)});
    }
  };
}
