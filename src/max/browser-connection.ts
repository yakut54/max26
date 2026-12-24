import { open, unlink } from "node:fs/promises";
import { chromium, type Page } from "playwright";
import { StopProcessing } from "./subscriptions.ts";

const lockPath = "/tmp/max26-subscriptions.lock";

export async function withMaxPage<T>(operation: (page: Page) => Promise<T>): Promise<T> {
  const lock = await open(lockPath, "wx").catch(() => {
    throw new StopProcessing("Another subscription operation is active or its lock needs inspection");
  });
  try {
    const browser = await chromium.connectOverCDP("http://127.0.0.1:9222", { timeout: 10_000 });
    try {
      const pages = browser.contexts().flatMap((context) => context.pages())
        .filter((page) => {
          try { return new URL(page.url()).origin === "https://web.max.ru"; }
          catch { return false; }
        });
      if (pages.length !== 1) throw new StopProcessing("Expected exactly one MAX tab");
      pages[0].setDefaultTimeout(10_000);
      return await operation(pages[0]);
    } finally {
      await browser.close();
    }
  } finally {
    await lock.close();
    await unlink(lockPath);
  }
}
