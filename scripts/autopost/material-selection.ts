import { randomInt } from "node:crypto";
import { dayStart, type AutoEntry, type Autopost } from "./autopost-model.ts";

export function selectMaterial(
  kind: "link" | "image",
  ids: Iterable<string>,
  entries: readonly AutoEntry[],
  now = Date.now(),
  draw: (max: number) => number = randomInt,
) {
  const available = new Set(ids);
  const counts = new Map<string, number>();
  const today = dayStart(now);
  for (const [index, entry] of entries.entries()) {
    if (entry.kind !== kind || entry.state === "cancelled") continue;
    const id = kind === "image" ? entry.fingerprint : entry.source;
    if (dayStart(entry.at) === today) available.delete(id);
    if (index < 500 && entry.state === "confirmed")
      counts.set(id, (counts.get(id) ?? 0) + 1);
  }
  let minimum = Infinity;
  let choices: string[] = [];
  for (const id of available) {
    const count = counts.get(id) ?? 0;
    if (count < minimum) {
      minimum = count;
      choices = [];
    }
    if (count === minimum) choices.push(id);
  }
  return choices.length ? choices[draw(choices.length)] : undefined;
}

export function availableLinks(config: Autopost) {
  const reserved = new Set(config.scheduled?.map(post => post.url));
  return config.links.filter(url => url !== config.greeting && url !== config.banner && !reserved.has(url));
}
