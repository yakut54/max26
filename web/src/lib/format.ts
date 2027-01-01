// Every timestamp shown in the interface is Novosibirsk time (UTC+7), see AGENTS.md.
const zone = "Asia/Novosibirsk";
const time = new Intl.DateTimeFormat("ru-RU",{timeZone:zone,dateStyle:"short",timeStyle:"medium",hourCycle:"h23"});
const day = new Intl.DateTimeFormat("ru-RU",{timeZone:zone,dateStyle:"short"});
const timeOfDay = new Intl.DateTimeFormat("ru-RU",{timeZone:zone,timeStyle:"medium",hourCycle:"h23"});
const shortTime = new Intl.DateTimeFormat("ru-RU",{timeZone:zone,hour:"2-digit",minute:"2-digit",hourCycle:"h23"});
const shortDay = new Intl.DateTimeFormat("ru-RU",{timeZone:zone,day:"2-digit",month:"2-digit"});

export const stamp = (value:number|null|undefined) => value ? time.format(value) : "—";
export const dayStamp = (value:number) => day.format(value);
export const clock = (value:number) => timeOfDay.format(value);
export const clockShort = (value:number) => shortTime.format(value);

export function momentLabel(value:number, now:number) {
  const day = shortDay.format(value);
  return (day === shortDay.format(now) ? "" : day + ", ") + clockShort(value);
}

export function formatCountdown(ms:number, zero:string) {
  const seconds=Math.max(0,Math.ceil(ms/1000));
  if(seconds>=3600){
    const minutes=String(Math.floor(seconds/60)%60).padStart(2,"0");
    return Math.floor(seconds/3600)+" ч "+minutes+" мин "+String(seconds%60).padStart(2,"0")+" сек";
  }
  return seconds ? Math.floor(seconds/60)+" мин "+String(seconds%60).padStart(2,"0")+" сек" : zero;
}
