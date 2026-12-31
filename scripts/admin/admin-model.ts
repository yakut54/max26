export type ReviewRequest = {
  chatId: string;
  campaign: number;
  at: number;
  choice: "check" | "published" | "absent";
};

export type Permission="ready"|"join"|"denied"|"unknown"|"mismatch"|"restricted"|"review"|"existing";
export type Verification={
  at:number;
  status:Permission;
  actual?:string;
  description:string;
  pins:string[];
  incomplete:boolean;
  reason:string;
};
export type Destination={
  dailyWindow?:{start:number;end:number;perCampaign?:boolean};
  id:string;
  name:string;
  url:string;
  disabled:boolean;
  archived:boolean;
  approved:boolean;
  manuallyApproved?:boolean;
  check:Verification;
};
export type ChatEdit = Pick<Destination,"name"|"url"> & {
  id?:string;
  dailyWindow?:Destination["dailyWindow"]|null;
  campaignIds?:number[];
};
export type Schedule={
  start?:number;
  end?:number;
  startsAt?:number;
  endsAt?:number;
};
export type Mailing=Schedule & {
  id:number;
  name:string;
  version:string;
  extraBanners?:string[];
  bannerMode?:import("./banners.ts").BannerMode;
  bannerStartDay?:number;
  captionVersion?:string;
  text:string;
  min:number;
  max:number;
  // Daily sending time in minutes from the Novosibirsk midnight. An end not later than the start crosses midnight;
  // an equal start and end cover the whole day. Missing values keep the default.
  targets:string[];
  muted:string[];
  status:"draft"|"active"|"archived";
};
export type Catalog={
  revision:number;
  lastCampaignId?:number;
  account:string;
  campaigns:Mailing[];
  autopost?:import("../autopost/autopost-model.ts").Autopost;
  chats:Destination[];
};

export function nextCampaignId(config:Catalog) {
  return Math.max(config.lastCampaignId ?? 0,...config.campaigns.map(item=>item.id))+1;
}

export function permitted(chat:Destination){
  return !chat.disabled&&!chat.archived&&chat.approved&&
    ["existing","ready","review"].includes(chat.check.status);
}
export function destinations(catalog:Catalog,mailing:Mailing){
  return mailing.targets.filter(id=>!mailing.muted.includes(id)&&
    catalog.chats.some(chat=>chat.id===id&&permitted(chat)));
}
export function minutesLabel(m:Mailing){
  if(m.min!==m.max) return m.min+"–"+m.max+" мин";
  return m.min%60===0?m.min/60+" ч":m.min+" мин";
}
// Default daily sending time of a campaign without its own: 06:00–23:00 Novosibirsk time.
export const defaultWindow={start:360,end:1380};
const day=1440;
const dayMs=86400000;
const offset=7*3600000;
const hhmm=(minutes:number)=>String(Math.floor(minutes/60)).padStart(2,"0")+":"+String(minutes%60).padStart(2,"0");

export function windowMinutes(m:Schedule){
  return {start:m.start??defaultWindow.start,end:m.end??defaultWindow.end};
}
// Duration of the daily sending time in minutes; 1440 for the whole day.
export function windowLength(m:Schedule){
  const {start,end}=windowMinutes(m);
  return (end-start+day)%day||day;
}
export function windowLabel(m:Schedule){
  return windowLength(m)===day?"круглосуточно":hhmm(windowMinutes(m).start)+"–"+hhmm(windowMinutes(m).end);
}
export function dailyLabel(window:NonNullable<Destination["dailyWindow"]>){
  return "Один пост на " + (window.perCampaign ? "каждую рассылку" : "все рассылки") + " за 24 часа";
}
// True when the daily sending time ends after the midnight.
export const crossesMidnight=(m:Schedule)=>{
  const {start,end}=windowMinutes(m);
  return end<=start&&windowLength(m)<day;
};
// Minute of the Novosibirsk day for a Unix timestamp.
export function localMinute(now:number){
  return Math.floor((now+offset)%dayMs/60000);
}

export type ScheduleState={
  open:boolean;
  reason?:"not_started"|"expired"|"outside_window";
  // When the closed sending time opens again, for a campaign that has not expired.
  next?:number;
};
// The campaign sends only inside its lifetime and its daily sending time.
export function scheduleState(m:Schedule,now:number):ScheduleState{
  if(m.startsAt!==undefined&&now<m.startsAt) return {open:false,reason:"not_started",next:m.startsAt};
  if(m.endsAt!==undefined&&now>=m.endsAt) return {open:false,reason:"expired"};
  const {start}=windowMinutes(m);
  if(((localMinute(now)-start+day)%day)<windowLength(m)) return {open:true};
  // The next sending time begins today or tomorrow at its start.
  const midnight=Math.floor((now+offset)/dayMs)*dayMs-offset;
  let next=midnight+start*60000;
  if(next<=now) next+=dayMs;
  return {open:false,reason:"outside_window",next};
}
export function sendingAllowed(m:Schedule,now:number){
  return scheduleState(m,now).open;
}

const dates=new Intl.DateTimeFormat("ru-RU",{timeZone:"Asia/Novosibirsk",day:"2-digit",month:"2-digit",year:"numeric"});
export const dateLabel=(now:number)=>dates.format(now);
export function scheduleLabel(m:Schedule){
  const parts=[windowLength(m)===day?"круглосуточно":"ежедневно "+windowLabel(m)];
  if(m.startsAt!==undefined) parts.push("с "+dateLabel(m.startsAt));
  if(m.endsAt!==undefined) parts.push("до "+dateLabel(m.endsAt));
  return parts.join(" · ");
}

export function dailyLimit(check:Verification){
  return /(?:^|[^\d])(?:1\s+|один\s+)?раз\s+в\s+(?:день|сутки)/iu.test([check.description,...check.pins].join("\n"));
}
