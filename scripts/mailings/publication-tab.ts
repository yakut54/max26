import type { Browser, Page } from "playwright";

export async function publicationTab(browser: Browser, restore: boolean) {
  const contexts = browser.contexts();
  const pages: Page[] = [];
  for (const context of contexts) {
    for (const page of context.pages()) {
      const url = new URL(page.url());
      if (url.origin !== "https://web.max.ru" || url.searchParams.has("start")) continue;
      if (!await page.evaluate(() => window.name.startsWith("max26-listings-"))) pages.push(page);
    }
  }
  if (pages.length === 1) return { page: pages[0], restored: false };
  if (pages.length || !restore || contexts.length !== 1) throw Error("Expected one MAX tab");
  const page = await contexts[0].newPage();
  try {
    await page.goto("https://web.max.ru/", { waitUntil: "domcontentloaded", timeout: 15000 });
    return { page, restored: true };
  } catch (error) {
    await page.close().catch(() => {});
    throw error;
  }
}
