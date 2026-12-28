import { chromium, type BrowserContext } from "playwright";
import { logEvent } from "./events/event-store.ts";
import { db } from "./db/catalog.ts";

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
      timezoneId: "Asia/Novosibirsk",
      viewport: null,
      args: [
        "--window-size=1440,900",
        "--window-position=0,0",
        "--remote-debugging-address=127.0.0.1",
        "--remote-debugging-port=9222",
      ],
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
        await logEvent({scope:"system",stage:"Chromium",level:response?.ok()?"info":"warning",
          message:"Открытие MAX",detail:response?"HTTP "+response.status():"Ответ не получен"});
      } catch {
        await logEvent({scope:"system",level:"error",stage:"Chromium",message:"Не удалось открыть MAX"});
        if (!stopping) console.error("MAX navigation did not complete. Check the browser screen.");
      }
      await closed;
    } finally {
      await context.close();
      context = undefined;
    }
    if (!stopping){
      await logEvent({scope:"system",level:"warning",stage:"Chromium",message:"Браузер закрыт. Повторный запуск"});
      console.log("Restarting Chromium with the persistent profile");
    }
  }
}

run().catch(async (error: unknown) => {
  const message = error instanceof Error ? error.message : "";
  const reason = /SingletonLock|ProcessSingleton|profile.*in use/i.test(message) ? "profile lock"
    : /X server|DISPLAY|X11/i.test(message) ? "display unavailable"
    : /Target page, context or browser has been closed/i.test(message) ? "Chromium exited"
    : "unknown launch error";
  console.error("Browser service failed:", reason);
  await logEvent({scope:"system",level:"error",stage:"Запуск Chromium",message:
    reason==="profile lock"?"Профиль занят":reason==="display unavailable"?"Экран недоступен":
    reason==="Chromium exited"?"Chromium закрылся":"Не удалось запустить браузер"});
  process.exitCode = 1;
}).finally(()=>db.end());
