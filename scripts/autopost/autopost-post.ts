import { type BrowserContext, type Page } from "playwright";
import { sourceTab } from "../max/max-tabs.ts";
import { readMessages, getImages } from "../max/max-messages.ts";
import { servicePage, emptyEditor } from "../max/max-tabs.ts";
import { type Message } from "../passenger/passenger.ts";
import { channel } from "./autopost-model.ts";
import { LoadingTimeout, stableValue, waitForContent } from "../max/max-ready.ts";
import { copyPostLink } from "../post-link.ts";
import { type Material } from "./autopost-max.ts";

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
