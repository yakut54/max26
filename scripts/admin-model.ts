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
  id:string;
  name:string;
  url:string;
  disabled:boolean;
  archived:boolean;
  approved:boolean;
  manuallyApproved?:boolean;
  check:Verification;
};
export type Mailing={
  id:number;
  name:string;
  version:string;
  captionVersion?:string;
  text:string;
  min:number;
  max:number;
  targets:string[];
  muted:string[];
  status:"draft"|"active"|"archived";
};
export type Catalog={
  revision:number;
  account:string;
  campaigns:Mailing[];
  chats:Destination[];
};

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

export function dailyLimit(check:Verification){
  return /(?:^|[^\d])(?:1\s+|один\s+)?раз\s+в\s+(?:день|сутки)/iu.test([check.description,...check.pins].join("\n"));
}
