import { chromium, type BrowserContext, type Page } from "playwright";
import { waitForDom } from "./dom-events.ts";

const origin = "https://web.max.ru";
const qrTitle =
  /Sign in to MAX via QR code|Войти в MAX по QR-коду|Вход в MAX по QR-коду/i;
const accountLink = /^https:\/\/max\.ru\/u\/[A-Za-z0-9_-]+$/;

export async function readQr(page: Page) {
  if (
    new URL(page.url()).origin !== origin ||
    !(await page.getByText(qrTitle).first().isVisible())
  )
    return;
  const qr = await waitForDom(
    page.locator("body"),
    async () => {
      const codes = await page
        .locator("svg,canvas,img")
        .evaluateAll((elements) =>
          elements.flatMap((node, index) => {
            const box = node.getBoundingClientRect();
            return box.width >= 180 &&
              box.width === box.height &&
              node.checkVisibility()
              ? [index]
              : [];
          }),
        );
      return codes.length === 1 ? codes[0] : undefined;
    },
    { timeout: 5000, quiet: 100 },
  );
  const image = await page
    .locator("svg,canvas,img")
    .nth(qr)
    .screenshot({ timeout: 3000 });
  return image.toString("base64");
}

export async function ownLink(context: BrowserContext) {
  const page = await context.newPage();
  try {
    page.setDefaultTimeout(5000);
    await page.evaluate(() => {
      window.name = "max26-listings-account";
    });
    await page.goto(origin + "/", {
      waitUntil: "domcontentloaded",
      timeout: 12000,
    });
    const nav = page.getByRole("navigation");
    await nav.getByRole("button", { name: /^(Contacts|Контакты)$/ }).click();
    await page
      .getByRole("heading", { name: /^(Contacts|Контакты)$/ })
      .first()
      .waitFor();
    await page
      .getByRole("button", { name: /^(Start chatting|Начать общение)$/ })
      .click();
    await page.getByText(/^(Invite via link|Пригласить по ссылке)$/).click();
    const copy = page.getByRole("button", {
      name: /^(Copy link|Скопировать ссылку)$/,
    });
    await copy.waitFor();
    if (new URL(page.url()).origin !== origin)
      throw Error("Открыта другая страница.");
    await context.grantPermissions(["clipboard-read", "clipboard-write"], {
      origin,
    });
    await page.bringToFront();
    await page.evaluate(() => navigator.clipboard.writeText(""));
    await copy.click();
    const result = await page.waitForFunction(async () => {
      const text = await navigator.clipboard.readText();
      return text || false;
    }, undefined, { timeout: 3000 }).then(handle => handle.jsonValue());
    if (!result) throw Error("MAX не вернул ссылку аккаунта.");
    const link = result.trim().replace(/\/$/, "");
    if (!accountLink.test(link)) throw Error("MAX не вернул ссылку аккаунта.");
    return link;
  } finally {
    await context.clearPermissions().catch(() => {});
    await page.close().catch(() => {});
  }
}

export async function assertAccount(context: BrowserContext, expected: string) {
  if (accountLink.test(expected) && (await ownLink(context)) !== expected)
    throw Error("Аккаунт MAX не совпадает со ссылкой в профиле.");
}

export async function checkLogin(expected: string) {
  const browser = await chromium.connectOverCDP("http://127.0.0.1:9222", {
    timeout: 5000,
  });
  try {
    const context = browser.contexts()[0];
    for (const page of context.pages()) {
      const qr = await readQr(page);
      if (qr) return { status: "waiting", qr } as const;
    }
    return {
      status: (await ownLink(context)) === expected ? "ready" : "mismatch",
    } as const;
  } finally {
    await browser.close();
  }
}
