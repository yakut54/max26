import { listingRepeatCheck } from "./listing-repeat.ts";
import { scheduledMaterial } from "./paid-material.ts";
import { type BrowserContext, type Page } from "playwright";
import { readMessages, getImages } from "../max/max-messages.ts";
import { prepareMessage, confirmMessage, editorText, readDraft, changedDraft } from "../max/max-editor.ts";
import { tripDeadline, type Message, type Trip } from "../passenger/passenger.ts";
import { alternatives, dayStart, type Autopost, type PostKind, type ScheduledPost } from "./autopost-model.ts";
import { pictures, saveReview, type StoredEntry } from "./autopost-store.ts";
import { photoDigest } from "./review.ts";
import { captureLink } from "../post-link.ts";
import { logEvent } from "../events/event-store.ts";
import { readPost } from "./autopost-post.ts";
import { findListing, inListingWindow, type SearchReport } from "./autopost-listing.ts";
import { changedLinks, readLinks, sameLinks } from "../max/message-links.ts";

export type Material = {
  kind: PostKind;
  source: string;
  sourceUrl?: string;
  fingerprint: string;
  message: Message;
  images: Awaited<ReturnType<typeof getImages>>;
  trip?: Trip;
};

export async function chooseMaterial(
  context: BrowserContext,
  config: Autopost,
  kind: PostKind,
  entries: StoredEntry[],
  account: string,
  trace = false,
  scheduled?: ScheduledPost,
  report: SearchReport = { checks: [], unavailable: 0 },
): Promise<Material | undefined> {
  const { checks } = report;
  if (kind === "scheduled") {
    if (!scheduled) throw Error("Проверьте расписание поста.");
    const post = await scheduledMaterial(context, config.target.id, scheduled.url, account);
    return { ...post, kind, fingerprint: post.fingerprint + ":" + scheduled.at };
  }
  if (kind === "greeting")
    return readPost(context, config.greeting, true, account);
  if (kind === "banner") {
    if (!config.banner) throw Error("Укажите ссылку на ежедневный баннер.");
    const post = await readPost(context, config.banner, false, account);
    if (post.images.length !== 1)
      throw Error("Проверьте изображение ежедневного баннера в MAX.");
    return { ...post, kind: "banner" as const };
  }
  const today = entries.filter(
    (e) => e.state !== "cancelled" && dayStart(e.at) === dayStart(Date.now()),
  );
  for (const type of alternatives(kind,config.listingReplacement)) {
    if (type === "listing") {
      const listing = await findListing(
        context,
        config,
        entries,
        account,
        trace,
        report,
      );
      if (listing) return listing;
      if (report.unavailable && kind === "listing") return;
      if (!config.sources.some(item => !item.paused)) checks?.push("Нет включённых источников");
      if (trace && !config.sources.some((item) => !item.paused))
        await logEvent({
          scope: "auto",
          level: "warning",
          stage: "Поиск объявления",
          message: "Нет включённых источников",
        });
    } else if (type === "image") {
      const available = await pictures();
      for (const [hash, image] of available) {
        if (today.some((e) => e.kind === "image" && e.fingerprint === hash))
          continue;
        return {
          kind: type,
          source: image.name,
          fingerprint: hash,
          message: { key: hash, forwarded: false, text: "", images: [hash] },
          images: [image],
        };
      }
      checks?.push(available.size ? "Все картинки уже использованы сегодня" : "Нет подходящих файлов в images");
      if (trace)
        await logEvent({
          scope: "auto",
          level: "info",
          stage: "Выбор картинки",
          message: available.size
            ? "Все доступные картинки уже использованы сегодня"
            : "Нет подходящих файлов в images",
        });
    } else {
      const link = config.links.find(
        (url) =>
          url !== config.banner &&
          !config.scheduled?.some(post => post.url === url) &&
          !today.some((e) => e.kind === "link" && e.source === url),
      );
      if (link) return readPost(context, link, false, account);
      checks?.push(config.links.length ? "Нет свободных ссылок на сегодня" : "Список ссылок пуст");
      if (trace)
        await logEvent({
          scope: "auto",
          level: "info",
          stage: "Выбор ссылки",
          message: config.links.length
            ? "Нет свободных ссылок на сегодня"
            : "Список ссылок пуст",
        });
    }
  }
}

export async function prepareAuto(
  page: Page,
  config: Autopost,
  material: Material,
  id:number,
  entries:StoredEntry[],
) {
  const before = await readMessages(page, "channel", 25);
  if (material.trip) {
    const duplicate = listingRepeatCheck(entries,before,Date.now())(material.trip);
    if (duplicate) throw Error(duplicate);
  }
  const previous = new Set(before.map((m) => m.key));
  const send = await prepareMessage(
    page,
    material.message,
    material.images,
    config.target,
  );
  return async (beforeClick:()=>Promise<void>) => {
    if(editorText((await readDraft(page)).trim())!==editorText(material.message.text).trim())
      throw Error(changedDraft);
    if(await page.getByRole("main").getByRole("button",{name:"Delete attachment"}).count()!==material.images.length)
      throw Error("Число вложений изменилось.");
    if (material.message.links?.length) {
      const links = await page.getByRole("main").getByRole("textbox").locator("a[href]").evaluateAll(readLinks);
      if (!sameLinks(material.message.links, links)) throw Error(changedLinks);
    }
    const sentAt = Date.now();
    if (material.trip && !inListingWindow(material.message.at, sentAt))
      throw Error("Объявление вышло за пределы последнего часа.");
    if (new URL(page.url()).pathname !== config.target.id ||
      (material.trip && sentAt >= tripDeadline(material.trip)))
      throw Error("Проверьте канал и время выезда.");
    await saveReview(config,id,{
      sentAt, step:0, previous:[...previous], links:material.message.links??[],
      photos:material.images.map(photoDigest),
    });
    await beforeClick();
    await send.click({ timeout: 3000 });
    const key = await confirmMessage(
      page,
      config.target.id,
      material.message,
      previous,
      sentAt,
    );
    return captureLink(page, { chatId: config.target.id, key }, true).catch(
      () => undefined,
    );
  };
}
