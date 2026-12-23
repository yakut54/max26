import { chromium, type BrowserContext } from "playwright";

let stopping = false;
let context: BrowserContext | undefined;

function closeBrowser(): void {
  void context?.close().catch(() => {
    console.error("Browser shutdown failed");
    process.exitCode = 1;
  });
}

process.on("SIGHUP", closeBrowser);
for (const signal of ["SIGTERM", "SIGINT"] as const) {
  process.on(signal, () => {
    stopping = true;
    closeBrowser();
  });
}

async function run(): Promise<void> {
  while (!stopping) {
    context = await chromium.launchPersistentContext("/profile", {
      headless: false,
      viewport: null,
      args: ["--window-size=1440,900", "--window-position=0,0"],
    });
    const closed = new Promise<void>((resolve) => {
      context?.once("close", () => resolve());
    });
    try {
      if (stopping) {
        await context.close();
        break;
      }
      const page = context.pages()[0] ?? await context.newPage();
      try {
        const response = await page.goto("https://web.max.ru/", {
          waitUntil: "domcontentloaded",
          timeout: 60_000,
        });
        console.log("MAX navigation HTTP status:", response?.status() ?? "unknown");
      } catch {
        if (!stopping) console.error("MAX navigation did not complete. Check the browser screen.");
      }
      await closed;
    } finally {
      await context.close();
      context = undefined;
    }
    if (!stopping) console.log("Restarting Chromium with the persistent profile");
  }
}

run().catch(() => {
  console.error("Browser service failed");
  process.exitCode = 1;
});
