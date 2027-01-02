import { chromium, type Page } from "playwright";
import { getImages } from "../max/max-messages.ts";
import { autoProgress, type Autopost, type PostPreview } from "./autopost-model.ts";
import { autoHistory, savePreview, storedPreview } from "./autopost-store.ts";
import { waitForContent } from "../max/max-ready.ts";
import { maxUrl } from "../max/chat-rules.ts";
import { type Material, chooseMaterial } from "./autopost-max.ts";
import { postKey, readPost } from "./autopost-post.ts";
import { currentWorkspace, LEGACY_WORKSPACE } from "../db/workspace.ts";
import { catalog } from "../db/catalog.ts";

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
  if (currentWorkspace() !== LEGACY_WORKSPACE) {
    const config = (await catalog())?.autopost;
    if (!config?.links.includes(url) && !config?.scheduled?.some(post => post.url === url))
      throw Error("Пост отсутствует в настройках канала.");
  }
  const saved = await storedPreview(url);
  if (saved) return saved;
  const preview = await readPublicPreview(url);
  await savePreview(url, preview);
  return preview;
}

export async function readPublicPreview(url: string): Promise<PostPreview> {
  const key = postKey(url);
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
        key,
        text,
        forwarded: false,
        images: sources,
      });
      return await makePreview(page, text, images);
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
  capture?: (post:Material) => void,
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
      capture?.(post);
      return { url, text: post.message.text, photoCount: post.images.length };
    }
    const page = await context.newPage();
    try {
      page.setDefaultTimeout(8000);
      await page.goto("https://web.max.ru/:settings/profile", {
        waitUntil: "domcontentloaded",
      });
      if (!account.startsWith("https://max.ru/u/")) await page.getByText(account, { exact: true }).waitFor();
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
