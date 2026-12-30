import { accountInterval, dayStart, upcomingPosts, type AutoEntry, type ScheduledPost } from "../../../../scripts/autopost/autopost-model.ts";

export type ScheduledRow = {
  post:ScheduledPost;
  entry?:AutoEntry;
  status:"sent"|"unconfirmed"|"pending"|"missed"|"next"|"queued";
};

export function scheduledRows(posts:ScheduledPost[] | undefined, entries:AutoEntry[], now:number) {
  const day=dayStart(now);
  const history=new Map<number,ScheduledRow>();
  for(const entry of entries){
    if(entry.kind!=="scheduled" || entry.state==="cancelled" || dayStart(entry.plannedAt)!==day) continue;
    if(history.has(entry.plannedAt)) continue;
    history.set(entry.plannedAt,{
      post:{url:entry.source,at:entry.plannedAt},entry,
      status:entry.state==="confirmed"?"sent":entry.state,
    });
  }
  for(const post of posts??[]){
    if((post.at<day && !post.daily) || post.at>=day+86400000) continue;
    const at=post.daily ? day+post.at-dayStart(post.at) : post.at;
    if(at+accountInterval<=now && !history.has(at))
      history.set(at,{post:{...post,at},status:"missed"});
  }
  const upcoming=upcomingPosts(posts,now).filter(post=>!history.has(post.at));
  const next=upcoming.map((post,index):ScheduledRow=>({post,status:index===0?"next":"queued"}));
  return {next,today:[...history.values()].sort((a,b)=>b.post.at-a.post.at)};
}
