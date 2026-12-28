import { type BrowserContext, type Page } from "playwright";
import { sourceTab } from "../max/max-tabs.ts";
import { readMessages, getImages } from "../max/max-messages.ts";
import { openChat } from "../max/max-tabs.ts";
import { readDraft } from "../max/max-editor.ts";
import { fingerprint, formatListing, isRepeat, parseTrip, defaultMessageLimit } from "../passenger/passenger.ts";
import { type Autopost } from "./autopost-model.ts";
import { type StoredEntry } from "./autopost-store.ts";
import { LoadingTimeout, stableValue, waitForContent } from "../max/max-ready.ts";
import { originalMessageUrl } from "../max/post-ref.ts";
import { logEvent } from "../events/event-store.ts";
import { errorLabel } from "../events/event-model.ts";
import { targetPage } from "./autopost-target.ts";

type ListingMedia =
  | {
      state: "ready";
      tiles: number;
      images: string[];
    }
  | { state: "unsupported" }
  | { state: "timeout" };

// MAX renders the photo tile of a message before it loads the image, so a tile without a loaded
// image means "still loading", not "no photo". A listing without tiles publishes as text, but the
// state must first stay quiet: a freshly posted message can receive its media block after the
// first render. Photos that never load are skipped, never published half-way.
async function listingMedia(page: Page, key: string): Promise<ListingMedia> {
  const row = page.locator('main [data-window-chat-key="' + key + '"]');
  const read = () =>
    row.evaluate((element) => {
      if (element.querySelector("video,audio"))
        return { state: "unsupported" as const };
      const tiles = Array.from(element.querySelectorAll("button.tile"));
      const images = tiles.flatMap((tile) => {
        const image = tile.querySelector("img");
        return image instanceof HTMLImageElement &&
          image.complete &&
          image.naturalWidth
          ? [image.currentSrc || image.src]
          : [];
      });
      if (images.length !== tiles.length) return;
      return { state: "ready" as const, tiles: tiles.length, images };
    });
  try {
    return await stableValue(read, 1500, 8000);
  } catch (error) {
    if (error instanceof LoadingTimeout) return { state: "timeout" };
    throw error;
  }
}

export async function findListing(
  context: BrowserContext,
  config: Autopost,
  entries: StoredEntry[],
  account: string,
  trace: boolean,
) {
  const known = entries
    .filter((e) => e.state !== "cancelled" && e.trip)
    .map((e) => e.trip!);
  const seen = new Set(
    entries
      .filter((e) => e.kind === "listing" && e.state !== "cancelled")
      .map((e) => fingerprint(e.content)),
  );
  const target = await targetPage(context, config, account, true);
  const draft = (await readDraft(target)).trim();
  const recent = await readMessages(target, "channel", 25);
  for (const message of recent) {
    if (message.text) seen.add(fingerprint(message.text));
    const trip = parseTrip(message, Date.now());
    if (trip) known.push(trip);
  }
  for (const source of config.sources.filter((item) => !item.paused)) {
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
      const messages = await readMessages(
        page,
        true,
        source.limit ?? defaultMessageLimit,
      );
      for (const message of messages.reverse()) {
        checked++;
        const text = formatListing(message.text);
        if (draft && text !== draft) {
          reject("Не совпадает с черновиком");
          continue;
        }
        const trip = parseTrip(message, Date.now(), reject);
        if (!trip) continue;
        if (
          seen.has(trip.fingerprint) ||
          known.some((previous) => isRepeat(trip, previous))
        ) {
          reject("Повтор");
          continue;
        }
        const media = await listingMedia(page, message.key);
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
        });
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
    } catch (error) {
      failure = errorLabel(error);
      throw error;
    } finally {
      if (trace)
        await logEvent({
          ...info,
          level: failure ? "error" : "info",
          message:
            failure ??
            (selected ? "Выбрано объявление" : "Подходящего объявления нет"),
          detail: [
            "Проверено " + checked,
            ...Array.from(rejected, ([key, value]) => key + " — " + value),
          ].join(" · "),
        });
    }
  }
  if (draft)
    throw Error(
      "Текстовый черновик в канале не совпадает с доступными объявлениями. Проверьте его в MAX.",
    );
}
