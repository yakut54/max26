import { splitSchedule } from "../autopost/paid-queue.ts";
import { bannerMinute, greetingMinute, dayStart, type Autopost } from "../autopost/autopost-model.ts";
import { postKey } from "../autopost/autopost-post.ts";
import type { Operation } from "../admin.ts";

export function changeScheduledPosts(auto: Autopost, op: Operation, now: number) {
  const {queue,held} = splitSchedule(auto.scheduled,dayStart(now));
  const previous = [...queue,...held];
  const remaining = previous.filter(post => post.at !== op.replaceAt);
  if (op.replaceAt !== undefined && remaining.length === previous.length)
    throw Error("Расписание изменилось. Обновите страницу.");
  if (op.action === "autopostRemoveSchedule") {
    if (op.replaceAt === undefined) throw Error("Выберите пост.");
    auto.scheduled = remaining;
    return;
  }
  const {url, times, daily} = op;
  if (typeof url !== "string" || !Array.isArray(times) || !times.length ||
      (daily !== undefined && typeof daily !== "boolean") ||
      times.some(at => !Number.isSafeInteger(at) || at <= now || at % 60000 !== 0))
    throw Error("Укажите ссылку и время публикаций.");
  postKey(url);
  if (auto.links.includes(url) || url === auto.banner || url === auto.greeting)
    throw Error("Ссылка уже используется в автопостинге.");
  const next = [...remaining, ...times.map(at => ({url,at,daily:!!daily}))].sort((a,b)=>a.at-b.at);
  for (const [index, post] of next.entries()) {
    const minute = (post.at - dayStart(post.at)) / 60000;
    if ((auto.greeting && minute === greetingMinute) || (auto.banner && minute === bannerMinute))
      throw Error("На это время уже назначен ежедневный пост.");
    if (next.slice(0,index).some(other => other.at === post.at ||
        other.daily && (post.at - other.at) % 86400000 === 0))
      throw Error("На это время уже назначена публикация.");
  }
  auto.scheduled = next;
}
