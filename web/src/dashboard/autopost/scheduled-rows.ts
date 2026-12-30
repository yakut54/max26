import { paidTiming, splitSchedule, type RetryTimes } from "../../../../scripts/autopost/paid-queue.ts";
import { accountInterval, dayStart, type AutoEntry, type ScheduledPost } from "../../../../scripts/autopost/autopost-model.ts";

export type ScheduledRow = {
  post: ScheduledPost;
  entry?: AutoEntry;
  status: "sent" | "unconfirmed" | "pending" | "held" | "late" | "next" | "queued";
};

export function scheduledRows(posts:ScheduledPost[] | undefined, entries:AutoEntry[], now:number, retries?:RetryTimes) {
  const day=dayStart(now);
  const history=new Map<number,ScheduledRow>();
  for(const entry of entries){
    if(entry.kind!=="scheduled" || entry.state==="cancelled" || history.has(entry.plannedAt)) continue;
    history.set(entry.plannedAt,{
      post:{url:entry.source,at:entry.plannedAt},entry,
      status:entry.state==="confirmed"?"sent":entry.state,
    });
  }
  const {queue,held}=splitSchedule(posts,day);
  const open=queue.filter(post=>!history.has(post.at));
  const first=paidTiming(open,now,retries)?.post;
  const next=open.map((post):ScheduledRow=>({
    post,status:post.at+accountInterval<=now ? "late" : post===first ? "next" : "queued",
  }));
  const previous=held.flatMap((post):ScheduledRow[]=>{
    const row=history.get(post.at);
    if(row) return row.status==="sent" ? [] : [row];
    return [{post,status:"held"}];
  });
  const today=[...history.values()].filter(row=>dayStart(row.post.at)===day);
  return {next,previous,today:today.sort((a,b)=>b.post.at-a.post.at)};
}
