// Every timestamp shown in the interface is Novosibirsk time (UTC+7), see AGENTS.md.
const zone = "Asia/Novosibirsk";
const time = new Intl.DateTimeFormat("ru-RU",{timeZone:zone,dateStyle:"short",timeStyle:"medium",hourCycle:"h23"});
const day = new Intl.DateTimeFormat("ru-RU",{timeZone:zone,dateStyle:"short"});
const timeOfDay = new Intl.DateTimeFormat("ru-RU",{timeZone:zone,timeStyle:"medium",hourCycle:"h23"});

export const stamp = (value:number|null|undefined) => value ? time.format(value) : "—";
export const dayStamp = (value:number) => day.format(value);
export const clock = (value:number) => timeOfDay.format(value);

export function formatCountdown(ms:number, zero:string) {
  const seconds=Math.max(0,Math.ceil(ms/1000));
  return seconds ? Math.floor(seconds/60)+" мин "+String(seconds%60).padStart(2,"0")+" сек" : zero;
}
