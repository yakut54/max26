import type { State } from "./scheduler.ts";

export function workWindow(now:number, startHour:number, stopHour:number) {
  if(!Number.isInteger(startHour)||!Number.isInteger(stopHour)||startHour<0||stopHour>23||startHour>=stopHour)
    throw Error("Invalid daily hours");
  const hour=3600000, day=24*hour;
  let midnight=Math.floor((now+7*hour)/day)*day-7*hour;
  if(now>=midnight+stopHour*hour) midnight+=day;
  return {start:midnight+startHour*hour,end:midnight+stopHour*hour};
}

export function canRecover(state:State, end:number, now:number) {
  return now<end && !state.pending && state.run?.status!=="stopped" &&
    !(state.run?.status==="finished" && state.run.end===end);
}
