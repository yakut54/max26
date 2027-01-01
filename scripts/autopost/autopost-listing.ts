import { listingRepeatCheck } from "./listing-repeat.ts";
import { listingPages, inListingWindow } from "./listing-history.ts";
import { errors, type BrowserContext, type Page } from "playwright";
import { sourceTab } from "../max/max-tabs.ts";
import { readMessages, getImages } from "../max/max-messages.ts";
import { openChat } from "../max/max-tabs.ts";
import { editorText, readDraft } from "../max/max-editor.ts";
import { translateListing } from "../passenger/translate-listing.ts";
import { dayStart, type AutoEntry, type Autopost, type Source } from "./autopost-model.ts";
import { type StoredEntry } from "./autopost-store.ts";
import { LoadingTimeout, SourceUnavailable, waitForContent } from "../max/max-ready.ts";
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

export type SearchReport = { checks: string[]; unavailable: number; position?: string };

export async function findListing(
  context: BrowserContext,
  config: Autopost,
  entries: StoredEntry[],
  account: string,
  trace: boolean,
  report: SearchReport = { checks: [], unavailable: 0 },
) {
  const { checks } = report;
  const target = await targetPage(context, config, account, true);
  const draft = (await readDraft(target)).trim();
  const recent = await readMessages(target, "channel", 25);
  const repeat = listingRepeatCheck(entries,recent,Date.now());
  const sources = sourceOrder(config.sources, entries);
  for (const [index, source] of sources.entries()) {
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
    let skipped = false;
    let stage = "Открытие чата и проверка названия";
    let opened: Page | undefined;
    try {
      const page = await openChat(context, source, account, true, sourceTab);
      opened = page;
      stage = "Загрузка истории";
      await waitForContent(page.getByRole("main"), "listing");
      if (new URL(page.url()).pathname !== source.id) throw Error("MAX сменил чат во время поиска.");
      stage = "Чтение сообщений";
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
          const candidate = await translateListing(message, now, reject);
          if (!candidate) continue;
          const { text, trip } = candidate;
          if (draft && editorText(text) !== editorText(draft)) {
            reject("Не совпадает с черновиком");
            continue;
          }
          const duplicate = repeat(trip);
          if (duplicate) {
            reject(duplicate);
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
          if (trip.originalText) {
            checks.push("Объявление переведено с тувинского на русский");
            if (trace) await logEvent({ ...info, level: "info", stage: "Перевод объявления",
              message: "Переведено с тувинского на русский", detail: originalMessageUrl(source.id, message.key) });
          }
          selected = true;
          return {
            kind: "listing" as const,
            source: "https://web.max.ru" + source.id,
            sourceUrl: originalMessageUrl(source.id, message.key),
            fingerprint: trip.fingerprint + ":" + message.key,
            trip,
            message: { ...message, text, images: media.images },
            images,
          };
        }
      }
    } catch (error) {
      skipped = error instanceof SourceUnavailable || error instanceof LoadingTimeout || error instanceof errors.TimeoutError;
      failure = error instanceof SourceUnavailable ? error.message : errorLabel(error);
      if (!skipped) throw error;
      report.unavailable++;
      if (opened && !opened.isClosed()) {
        const main = opened.getByRole("main");
        const rows = await main.locator("[data-window-chat-key]").count().catch(() => undefined);
        if (rows !== undefined) stage += " · Строк истории в MAX " + rows;
      }
    } finally {
      const next = sources[index + 1];
      const detail = [
        "Источник " + (index + 1) + " из " + sources.length,
        ...(report.position ? [report.position] : []),
        ...(failure ? [stage] : []),
        "Проверено " + checked,
        ...Array.from(rejected, ([key, value]) => key + " — " + value),
        ...(!selected && (!failure || skipped) && next ? ["Следующий чат · " + next.name] : []),
      ].join(" · ");
      const message = skipped ? "Источник пропущен · " + failure :
        failure ?? (selected ? "Выбрано объявление" : "Подходящего объявления нет");
      checks.push(source.name + " · " + message + " · " + detail);
      if (trace)
        await logEvent({
          ...info,
          level: skipped ? "warning" : failure ? "error" : "info",
          message,
          detail,
        });
    }
  }
  if (draft)
    throw Error(unmatchedDraft);
}
