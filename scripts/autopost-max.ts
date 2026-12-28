import { chromium, type BrowserContext, type Page } from "playwright";
import {
  chatTab,
  sourceTab,
  servicePage,
  emptyEditor,
  openChat,
  readMessages,
  readDraft,
  getImages,
  prepareMessage,
  confirmMessage,
} from "./max-messages.ts";
import {
  fingerprint,
  formatListing,
  isRepeat,
  parseTrip,
  defaultMessageLimit,
  type Message,
  type Trip,
} from "./passenger.ts";
import {
  alternatives,
  autoProgress,
  channel,
  dayStart,
  type Autopost,
  type PostKind,
  type PostPreview,
} from "./autopost-model.ts";
import {
  autoHistory,
  pictures,
  savePreview,
  storedPreview,
  type StoredEntry,
} from "./autopost-store.ts";
import {
  LoadingTimeout,
  stableValue,
  waitForChat,
  waitForContent,
} from "./max-ready.ts";
import { maxUrl } from "./verify.ts";
import { originalMessageUrl } from "./post-ref.ts";
import { captureLink, copyPostLink } from "./post-link.ts";
import { logEvent } from "./event-store.ts";
import { errorLabel } from "./event-model.ts";

type Material = {
  kind: PostKind;
  source: string;
  sourceUrl?: string;
  fingerprint: string;
  message: Message;
  images: Awaited<ReturnType<typeof getImages>>;
  trip?: Trip;
};

// Only retire tabs created by the previous per-chat reader. A draft always takes priority.
export async function compactAutopostTabs(
  context: BrowserContext,
  config: Autopost,
) {
  const targetName = chatTab(config.target.id);
  const sourceNames = new Set(
    config.sources.map((source) => chatTab(source.id)),
  );
  const tabs: { page: Page; name: string; path: string }[] = [];
  for (const page of context.pages()) {
    const url = new URL(page.url());
    if (url.origin !== "https://web.max.ru") continue;
    const name = await page.evaluate(() => window.name);
    if (name === targetName || name === sourceTab || sourceNames.has(name))
      tabs.push({ page, name, path: url.pathname });
  }
  const targets = tabs.filter((tab) => tab.name === targetName);
  const target =
    targets.find((tab) => tab.path === config.target.id) ?? targets[0];
  const sources = tabs.filter(
    (tab) => tab.name === sourceTab || sourceNames.has(tab.name),
  );
  let reader = sources.find((tab) => tab.name === sourceTab);
  if (!reader) {
    for (const tab of sources) {
      if (
        tab.name === chatTab(tab.path) &&
        (await emptyEditor(tab.page, tab.name, tab.path))
      ) {
        reader = tab;
        break;
      }
    }
  }
  if (reader && reader.name !== sourceTab) {
    await reader.page.evaluate((name) => {
      window.name = name;
    }, sourceTab);
  }
  for (const tab of tabs) {
    if (tab === target || tab === reader || tab.name === sourceTab) continue;
    if (tab.path !== "/" && tab.name !== chatTab(tab.path)) continue;
    if (await emptyEditor(tab.page, tab.name, tab.path)) await tab.page.close();
  }
}

export function editorIssue(
  editable: boolean,
  attachments: number,
  draft: string,
  allowDraft: boolean,
) {
  if (attachments)
    return "В канале есть черновик с вложением. Проверьте его в MAX.";
  if (draft.trim() && !allowDraft)
    return "В канале есть текстовый черновик. Проверьте его в MAX.";
  if (!editable)
    return "Редактор канала недоступен для ввода. Проверьте права публикации.";
}

export async function targetPage(
  context: BrowserContext,
  config: Autopost,
  account: string,
  allowDraft = false,
) {
  const page = await openChat(context, config.target, account, true);
  try {
    await waitForChat(page, config.target.id);
  } catch (error) {
    if (error instanceof LoadingTimeout)
      throw new LoadingTimeout("MAX не завершил загрузку канала.");
    throw error;
  }
  const main = page.getByRole("main");
  const box = main.getByRole("textbox");
  const attachments = await main
    .getByRole("button", { name: "Delete attachment" })
    .count();
  const issue = editorIssue(
    await box.isEditable(),
    attachments,
    await readDraft(page),
    allowDraft,
  );
  if (issue) throw Error(issue);
  return page;
}

export async function inspectTarget(config: Autopost, account: string) {
  const browser = await chromium.connectOverCDP("http://127.0.0.1:9222");
  try {
    await targetPage(browser.contexts()[0], config, account);
  } finally {
    await browser.close();
  }
}

export async function previewAuto(config: Autopost, account: string) {
  const browser = await chromium.connectOverCDP("http://127.0.0.1:9222");
  try {
    const entries = await autoHistory(config);
    const progress = autoProgress(
      entries,
      config.cycle.length,
      config.periodHours,
    );
    const material = await chooseMaterial(
      browser.contexts()[0],
      config,
      config.cycle[progress.slot],
      entries,
      account,
    );
    if (!material) throw Error("Нет подходящих материалов.");
    return {
      kind: material.kind,
      source: material.source,
      text: material.message.text,
      photoCount: material.images.length,
    };
  } finally {
    await browser.close();
  }
}

async function makePreview(
  page: Page,
  text: string,
  images: Material["images"],
): Promise<PostPreview> {
  const thumbnails = await page.evaluate(async (photos) => {
    const result: string[] = [];
    for (const photo of photos) {
      const bytes = Uint8Array.from(atob(photo.data), (char) =>
        char.charCodeAt(0),
      );
      const image = await createImageBitmap(
        new Blob([bytes], { type: photo.type }),
      );
      try {
        const scale = Math.min(1, 480 / Math.max(image.width, image.height));
        const canvas = document.createElement("canvas");
        canvas.width = Math.max(1, Math.round(image.width * scale));
        canvas.height = Math.max(1, Math.round(image.height * scale));
        const drawing = canvas.getContext("2d")!;
        drawing.fillStyle = "#fff";
        drawing.fillRect(0, 0, canvas.width, canvas.height);
        drawing.drawImage(image, 0, 0, canvas.width, canvas.height);
        result.push(canvas.toDataURL("image/jpeg", 0.85));
      } finally {
        image.close();
      }
    }
    return result;
  }, images);
  return { text, thumbnails };
}

export async function previewLink(url: string): Promise<PostPreview> {
  postKey(url);
  const saved = await storedPreview(url);
  if (saved) return saved;
  const browser = await chromium.connectOverCDP("http://127.0.0.1:9222");
  try {
    const page = await browser.contexts()[0].newPage();
    try {
      page.setDefaultTimeout(8000);
      const response = await page.goto(url, {
        waitUntil: "domcontentloaded",
        timeout: 12000,
      });
      if (!response?.ok() || page.url() !== url)
        throw Error("Пост недоступен в MAX.");
      const card = page.locator(".card");
      const link = url.replace("https://max.ru/", "https://web.max.ru/");
      await card.locator('a[href="' + link + '"]').waitFor();
      const description = card.locator(".description");
      const text = (await description.innerText()).trim();
      const sources = await description
        .locator("img.attachmentThumb")
        .evaluateAll((nodes) =>
          nodes.map((node) => (node as HTMLImageElement).src),
        );
      if (
        !sources.length &&
        (!text || (await description.locator(".attachmentIcon").count()))
      )
        throw Error("MAX не показал фото. Откройте оригинал.");
      const images = await getImages(page, {
        key: postKey(url),
        text,
        forwarded: false,
        images: sources,
      });
      const preview = await makePreview(page, text, images);
      await savePreview(url, preview);
      return preview;
    } finally {
      await page.close();
    }
  } finally {
    await browser.close();
  }
}

export async function inspectAutoInput(
  kind: "link" | "source",
  input: string,
  account: string,
) {
  const url = kind === "source" ? maxUrl(input) : input.trim();
  if (kind === "link") postKey(url);
  const browser = await chromium.connectOverCDP("http://127.0.0.1:9222");
  const context = browser.contexts()[0];
  try {
    if (kind === "link") {
      const post = await readPost(
        context,
        url,
        false,
        undefined,
        async (page, material) => {
          const preview = await makePreview(
            page,
            material.message.text,
            material.images,
          );
          await savePreview(url, preview);
        },
      );
      return { url, text: post.message.text, photoCount: post.images.length };
    }
    const page = await context.newPage();
    try {
      page.setDefaultTimeout(8000);
      await page.goto("https://web.max.ru/:settings/profile", {
        waitUntil: "domcontentloaded",
      });
      await page.getByText(account, { exact: true }).waitFor();
      await page.goto(url, { waitUntil: "domcontentloaded" });
      if (new URL(page.url()).hostname === "max.ru") {
        const href = await page
          .locator('a[href^="https://web.max.ru/"]')
          .first()
          .getAttribute("href");
        if (!href || new URL(href).origin !== "https://web.max.ru")
          throw Error("Откройте чат и скопируйте его адрес из web.max.ru.");
        await page.goto(href, { waitUntil: "domcontentloaded" });
      }
      const profile = page
        .getByRole("main")
        .getByRole("button", { name: /^Open .+'s profile$/ })
        .first();
      await profile.waitFor();
      const actual = new URL(page.url());
      if (
        actual.origin !== "https://web.max.ru" ||
        !/^\/-\d+$/.test(actual.pathname)
      )
        throw Error("Не удалось определить чат MAX.");
      await waitForContent(page.getByRole("main"), "source");
      await page
        .locator("main [data-window-chat-key] [data-bubbles-variant]")
        .first()
        .waitFor();
      const name = (await profile.getAttribute("aria-label"))?.slice(5, -10);
      if (!name) throw Error("Не удалось прочитать название чата.");
      return { id: actual.pathname, name };
    } finally {
      await page.close();
    }
  } finally {
    await browser.close();
  }
}

export function postKey(url: string) {
  const match =
    /^https:\/\/max\.ru\/channel_gruzidogruzipereezdKrai\/([\w-]{11})$/.exec(
      url,
    );
  if (!match) throw Error("Проверьте ссылку на исходный пост.");
  const key = Buffer.from(match[1], "base64url");
  if (key.length !== 8 || key.toString("base64url") !== match[1])
    throw Error("Неверный ID поста.");
  return key.readBigUInt64BE().toString();
}

// The channel feed can assign a local key to a post instead of its public ID.
// Use the preview only to narrow the search. The link copied from MAX must match exactly.
export async function resolvePostKey(
  url: string,
  messages: Message[],
  caption: string,
  copy: (key: string) => Promise<string | undefined>,
) {
  const key = postKey(url);
  if (messages.some((message) => message.key === key)) return key;
  const candidates = messages.filter(
    (message) =>
      message.text.trim() === caption && (caption || message.images?.length),
  );
  for (const candidate of candidates.slice(0, 5)) {
    if ((await copy(candidate.key)) === url) return candidate.key;
  }
  throw Error("MAX открыл канал, но не удалось подтвердить ссылку на пост.");
}

async function openPost(page: Page, url: string, tag: string) {
  const webUrl = url.replace("https://max.ru/", "https://web.max.ru/");
  await page.goto(url, { waitUntil: "domcontentloaded" });
  const link = page.locator('a[href="' + webUrl + '"]');
  await link.waitFor();
  const caption = await page
    .locator(".card .description")
    .innerText()
    .then((text) => text.trim());
  await link.click();
  await page.waitForURL("https://web.max.ru" + channel);
  await page.evaluate((name) => {
    window.name = name;
  }, tag);
  await waitForContent(page.getByRole("main"), "source");
  const messages = await readMessages(page, "channel", 100);
  return resolvePostKey(url, messages, caption, (key) =>
    copyPostLink(page, { chatId: channel, key }, true),
  );
}

export async function readPost(
  context: BrowserContext,
  url: string,
  greeting: boolean,
  account?: string,
  onRead?: (page: Page, material: Material) => Promise<void>,
): Promise<Material> {
  const key = postKey(url);
  const page = account
    ? await servicePage(context, sourceTab, account)
    : await context.newPage();
  try {
    const tag = account ? sourceTab : "max26-listings-repost";
    const path = new URL(page.url()).pathname;
    if (
      account &&
      path !== "/:settings/profile" &&
      path !== "/" &&
      !(await emptyEditor(page, tag, path))
    )
      throw Error("Проверьте черновик на вкладке источника MAX.");
    await page.evaluate((name) => {
      window.name = name;
    }, tag);
    page.setDefaultTimeout(8000);
    const rowKey = await openPost(page, url, tag);
    const row = page.locator('main [data-window-chat-key="' + rowKey + '"]');
    await row.waitFor();
    if (new URL(page.url()).pathname !== channel || (await row.count()) !== 1)
      throw Error("MAX открыл другой пост.");
    const media = await stableValue(
      () =>
        row.evaluate((element) => {
          if (element.querySelector("video,audio")) return "unsupported";
          const tiles = Array.from(element.querySelectorAll("button.tile"));
          if (
            tiles.some((tile) => {
              const image = tile.querySelector("img");
              return !image || !image.complete || !image.naturalWidth;
            })
          )
            return;
          return tiles.length;
        }),
      500,
      8000,
    );
    if (media === "unsupported")
      throw Error(
        "В исходном посте есть видео или аудио. Поддерживаются только фотографии.",
      );
    const [message] = await readMessages(page, true, 1, rowKey);
    if (!message || (!message.text && !message.images?.length))
      throw Error("MAX не загрузил исходный пост.");
    if (message.images?.length !== media)
      throw new LoadingTimeout("MAX не завершил загрузку фотографий поста.");
    const images = await getImages(page, message);
    const material: Material = {
      kind: greeting ? "greeting" : "link",
      source: url,
      fingerprint: key,
      message,
      images,
    };
    await onRead?.(page, material);
    return material;
  } catch (error) {
    if (
      error instanceof LoadingTimeout ||
      (error instanceof Error && error.name === "TimeoutError")
    )
      throw new LoadingTimeout(
        "MAX не завершил загрузку поста. Повторите проверку.",
      );
    throw error;
  } finally {
    if (!account) await page.close();
  }
}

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

async function findListing(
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

export async function chooseMaterial(
  context: BrowserContext,
  config: Autopost,
  kind: PostKind,
  entries: StoredEntry[],
  account: string,
  trace = false,
): Promise<Material | undefined> {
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
  for (const type of alternatives(kind)) {
    if (type === "listing") {
      const listing = await findListing(
        context,
        config,
        entries,
        account,
        trace,
      );
      if (listing) return listing;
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
          !today.some((e) => e.kind === "link" && e.source === url),
      );
      if (link) return readPost(context, link, false, account);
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
) {
  const before = await readMessages(page, "channel", 25);
  if (
    material.trip &&
    before.some((m) => fingerprint(m.text) === material.trip?.fingerprint)
  )
    throw Error("В канале уже есть это объявление.");
  const previous = new Set(before.map((m) => m.key));
  const send = await prepareMessage(
    page,
    material.message,
    material.images,
    config.target,
  );
  return async () => {
    if (
      new URL(page.url()).pathname !== config.target.id ||
      (material.trip && Date.now() >= material.trip.start)
    )
      throw Error("Проверьте канал и время выезда.");
    const sentAt = Date.now();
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
