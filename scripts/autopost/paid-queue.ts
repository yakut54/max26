import type { AutoEntry, ScheduledPost } from "./autopost-model.ts";

const day = 86400000;
const minute = 60000;
export const preparationWindow = 20 * minute;
export type RetryTimes = Record<number, number>;

export function splitSchedule(posts: ScheduledPost[] = [], today: number) {
  const queue: ScheduledPost[] = [];
  const held: ScheduledPost[] = [];
  for (const post of posts) {
    if (!post.daily) {
      (post.at < today ? held : queue).push(post);
      continue;
    }
    let at = post.at;
    while (at < today) {
      held.push({ url: post.url, at });
      at += day;
    }
    queue.push({ ...post, at });
  }
  return { queue: queue.sort((a,b) => a.at - b.at), held };
}

export function completeSchedule(posts: ScheduledPost[], planned: number, source: string) {
  return posts.flatMap(post => {
    if (post.url !== source || post.at > planned) return [post];
    if (!post.daily) return post.at === planned ? [] : [post];
    if ((planned - post.at) % day) return [post];
    const previous = splitSchedule([post], planned).held;
    return [...previous, { ...post, at: planned + day }];
  });
}

export function paidTiming(queue: ScheduledPost[], now: number, retries: RetryTimes = {}) {
  const ready = (post: ScheduledPost) => Math.max(post.at, retries[post.at] ?? 0);
  const due = queue.filter(post => ready(post) <= now);
  const imminent = queue.find(post => post.at > now && post.at <= now + minute);
  // Give a new slot its own minute even if an older publication needs a retry.
  const current = due.find(post => post.at + minute > now && !retries[post.at]);
  const post = current ?? imminent ?? due[0] ?? queue.slice().sort((a,b) => ready(a) - ready(b))[0];
  if (!post) return;
  return { post, ready: ready(post), priority: queue[0].at <= now + minute };
}

export function outstanding(entries: AutoEntry[]) {
  return entries.filter(entry => entry.kind === "scheduled" && entry.state !== "cancelled")
    .map(entry => entry.plannedAt);
}
