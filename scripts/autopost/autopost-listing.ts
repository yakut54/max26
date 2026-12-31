import { listingPages, inListingWindow } from "./listing-history.ts";
import { type BrowserContext, type Page } from "playwright";
import { sourceTab } from "../max/max-tabs.ts";
import { readMessages, getImages } from "../max/max-messages.ts";
import { openChat } from "../max/max-tabs.ts";
import { editorText, readDraft } from "../max/max-editor.ts";
import { fingerprint, formatListing, isRepeat } from "../passenger/passenger.ts";
import { parseListing, publishableListing } from "../passenger/listing.ts";
import { dayStart, type AutoEntry, type Autopost, type Source } from "./autopost-model.ts";
import { type StoredEntry } from "./autopost-store.ts";
import { LoadingTimeout, waitForContent } from "../max/max-ready.ts";
import { loadListingMedia, type MessageMedia } from "../max/message-media.ts";
import { originalMessageUrl } from "../max/post-ref.ts";
import { logEvent } from "../events/event-store.ts";
import { errorLabel } from "../events/event-model.ts";
import { targetPage } from "./autopost-target.ts";
import { unmatchedDraft } from "./draft-recovery.ts";

async function listingMedia(page: Page, key: string, count:number): Promise<MessageMedia | {state:"timeout"}> {
  try {
    return await loadListingMedia(page, key, count);
  } catch (error) {
    if (error instanceof LoadingTimeout || error instanceof Error &&
      (error.name==="TimeoutError" || error.message==="Число вложений изменилось.")) return { state: "timeout" };
    throw error;
  }
}

export { inListingWindow };

export function sourceOrder(sources: Source[], entries: AutoEntry[]) {
  // History is newest first. A preview or a fallback must not advance the search.
  const last = entries.find(entry => entry.kind === "listing" && (entry.state === "confirmed" || entry.state === "unconfirmed"));
  const start = sources.findIndex(source => "https://web.max.ru" + source.id === last?.source) + 1;
  return [...sources.slice(start), ...sources.slice(0, start)].filter(source => !source.paused);
}

export async function findListing(
  context: BrowserContext,
  config: Autopost,
  entries: StoredEntry[],
  account: string,
  trace: boolean,
  checks?: string[],
) {
  const known = entries
    .filter((e) => e.state !== "cancelled" && e.trip)
    .map((e) => e.trip!);
  const seen = new Set(
    entries
      .filter((e) => e.kind === "listing" && e.state !== "cancelled" && dayStart(e.at) === dayStart(Date.now()))
      .map((e) => fingerprint(e.content)),
  );
  const target = await targetPage(context, config, account, true);
  const draft = (await readDraft(target)).trim();
  const recent = await readMessages(target, "channel", 25);
  for (const message of recent) {
    if (message.text && message.at !== undefined && dayStart(message.at) === dayStart(Date.now()))
      seen.add(fingerprint(message.text));
    const trip = parseListing(message, Date.now());
    if (trip) known.push(trip);
  }
  for (const source of sourceOrder(config.sources, entries)) {
    const info = {
      scope: "auto" as const,
      chatId: source.id,
      chatName: source.name,
      stage: "Поиск объявления",
    };
    const rejected = new Map<string, number>();
    const reject = (reason: string) =>
      rejected.set(reason, (rejected.get(reason) ?? 0) + 1);
    let checked = 0;
    let selected = false;
    let failure: string | undefined;
    try {
      const page = await openChat(context, source, account, false, sourceTab);
      await waitForContent(page.getByRole("main"), "source");
      for await (const messages of listingPages(page)) {
        for (const message of messages) {
          checked++;
          const now = Date.now();
          if (!inListingWindow(message.at, now)) {
            reject(message.at === undefined || message.at > now
              ? "Дата сообщения неизвестна или в будущем"
              : message.at < dayStart(now) + 5 * 3600000
                ? "До 05:00 текущего дня по Новосибирску" : "Старше одного часа");
            continue;
          }
          const text = formatListing(message.text);
          if (draft && editorText(text) !== editorText(draft)) {
            reject("Не совпадает с черновиком");
            continue;
          }
          const trip = publishableListing(message, now, reject);
          if (!trip) continue;
          if (
            seen.has(trip.fingerprint) ||
            known.some((previous) => isRepeat(trip, previous))
          ) {
            reject("Повтор");
            continue;
          }
          const media = await listingMedia(page, message.key, message.photoCount??0);
          if (media.state !== "ready") {
            reject(
              media.state === "unsupported"
                ? "В объявлении видео или аудио"
                : "Фото не загрузилось",
            );
            continue;
          }
          if (draft && media.images.length) {
            reject("Не совпадает с черновиком");
            continue;
          }
          const images = await getImages(page, {
            ...message,
            images: media.images,
          }).catch(error => {
            if (page.isClosed()) throw error;
            reject(error instanceof Error && error.message.startsWith("Источник изображения")
              ? error.message : "Не удалось скачать фото");
            return undefined;
          });
          if (!images) continue;
          selected = true;
          return {
            kind: "listing" as const,
            source: "https://web.max.ru" + source.id,
            sourceUrl: originalMessageUrl(source.id, message.key),
            fingerprint: trip.fingerprint,
            trip,
            message: { ...message, text, images: media.images },
            images,
          };
        }
      }
    } catch (error) {
      failure = errorLabel(error);
      throw error;
    } finally {
      const detail = [
        "Проверено " + checked,
        ...Array.from(rejected, ([key, value]) => key + " — " + value),
      ].join(" · ");
      const message = failure ?? (selected ? "Выбрано объявление" : "Подходящего объявления нет");
      checks?.push(source.name + " · " + message + " · " + detail);
      if (trace)
        await logEvent({
          ...info,
          level: failure ? "error" : "info",
          message,
          detail,
        });
    }
  }
  if (draft)
    throw Error(unmatchedDraft);
}
