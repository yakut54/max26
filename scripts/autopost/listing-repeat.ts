import { fingerprint, isRepeat, type Message, type Trip } from "../passenger/passenger.ts";
import { parseListing } from "../passenger/listing.ts";
import type { StoredEntry } from "./autopost-store.ts";

const repeatDelay = 10 * 3600000;

export function listingRepeatCheck(entries: StoredEntry[], channel: Message[], now: number) {
  const history = entries.filter(entry => entry.state !== "cancelled");
  const recent = channel.map(message => ({
    at: message.at,
    text: fingerprint(message.text),
    trip: parseListing(message, now),
  }));

  return (trip: Trip) => {
    const previous = history.find(entry => entry.kind === "listing" &&
      (entry.trip ? isRepeat(trip,entry.trip) : fingerprint(entry.content) === trip.fingerprint));
    if (previous && previous.state !== "confirmed") return "Повтор · отправка не подтверждена";

    const index = recent.findLastIndex(row => row.text === trip.fingerprint ||
      (row.trip && isRepeat(trip,row.trip)) ||
      (previous && (row.text === previous.trip?.fingerprint || row.text === fingerprint(previous.content))));
    if (!previous && index < 0) return;
    const matched = recent[index];
    const at = Math.max(previous?.at ?? 0,matched?.at ?? 0);
    if (!at || now - at <= repeatDelay) return "Повтор · прошло не больше 10 часов";

    // MAX includes manual posts. A journal entry and its channel message count only once.
    const confirmed = history.filter(entry => entry.state === "confirmed" && entry.at > at).length;
    const visible = index < 0 ? recent.filter(row => row.at !== undefined && row.at > at).length
      : recent.length - index - 1;
    if (Math.max(confirmed,visible) <= 10) return "Повтор · после публикации не больше 10 сообщений";
  };
}
