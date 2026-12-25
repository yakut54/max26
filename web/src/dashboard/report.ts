// Shape of the report the dashboard server streams. scripts/dashboard.ts typechecks the server against it.
export type Gap = "missing"|"overlap"|"limit"|"unavailable";
export type Check = {at:number; reason:string; count?:number; gap?:Gap};
export type Entry = {at:number|null; source:"snapshot"|"confirmed"; threshold:number};
export type ChatReport = {id:string; name:string; threshold?:number; check?:Check; entries:Entry[]};
export type Report = {
  totalChats?:number;
  waiting?:string[];
  run?:{status:"running"|"finished"|"stopped"; end:number};
  pass?:number;
  cursor:number;
  completedPasses:number;
  nextAt:number;
  current?:string;
  pending?:string;
  pausedAt?:number;
  chats:ChatReport[];
  pause?:boolean;
  workerOnline?:boolean;
};
export type FeedEvent = {online:boolean; latest:Report|null; lastRead:number};
