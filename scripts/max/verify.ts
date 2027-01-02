import { chromium, type Page } from "playwright";
import type { Destination, Verification } from "../admin/admin-model.ts";
import { assertWritableChat } from "./read-only-sources.ts";
import { waitForChat, LoadingTimeout } from "./max-ready.ts";
import { maxUrl, conditional, rulesFor, applyVerification } from "./chat-rules.ts";
import { readRules } from "./read-rules.ts";

export async function inspect(page: Page, chat: Destination) {
  const main = page.getByRole("main");
  const profile = main
    .getByRole("button", { name: /^Open .+'s profile$/ })
    .first();
  const box = main.getByRole("textbox");
  const upload = main.getByRole("button", { name: "Upload file", exact: true });
  await waitForChat(page, chat.id, chat.check.pins.length > 0);
  const actual = (await profile.getAttribute("aria-label"))?.slice(5, -10);
  const info = await readRules(page, chat.check.pins.length > 0);
  await upload.waitFor({ timeout: 5000 });
  let status: Verification["status"] = rulesFor(
    info.description,
    info.pins,
    info.incomplete,
  );
  let reason =
    status === "restricted"
      ? "Найден запрет на рекламу или ссылки"
      : status === "review"
        ? "Проверьте правила и подтвердите разрешение"
        : "Публикация доступна";
  if (actual !== chat.name) {
    status = "mismatch";
    reason = "Название в MAX отличается";
  } else if (
    !(await box.isVisible()) ||
    !(await box.isEditable()) ||
    !(await upload.isVisible()) ||
    !(await upload.isEnabled())
  ) {
    status = "denied";
    reason = "Недоступна отправка текста или баннера";
  }
  if (
    status === "review" &&
    conditional.test([info.description, ...info.pins].join("\n"))
  ) {
    reason = "Есть условия размещения. Сверьте правила чата";
  }
  return { at: Date.now(), actual, status, reason, ...info };
}

export async function verify(
  chat: Destination,
  account: string,
): Promise<Destination> {
  const browser = await chromium.connectOverCDP("http://127.0.0.1:9222");
  const page = await browser.contexts()[0].newPage();
  page.setDefaultTimeout(5000);
  const result = { ...chat };
  const fail = (status: Verification["status"], reason: string) => ({
    ...result,
    approved: false,
    check: {
      at: Date.now(),
      status,
      reason,
      description: "",
      pins: [],
      incomplete: true,
    },
  });
  try {
    await page.goto("https://web.max.ru/", {
      waitUntil: "domcontentloaded",
      timeout: 15000,
    });
    const nav = page.getByRole("navigation");
    await nav.getByRole("button", { name: "Settings", exact: true }).click();
    if (!account.startsWith("https://max.ru/u/")) await page.getByText(account, { exact: true }).waitFor();
    await nav.getByRole("button", { name: /^All/ }).click();
    if (chat.id.startsWith("/-")) {
      await page.goto("https://web.max.ru" + chat.id, {
        waitUntil: "domcontentloaded",
      });
    } else {
      const url = maxUrl(chat.url);
      if (url.startsWith("https://web.max.ru/"))
        await page.goto(url, { waitUntil: "domcontentloaded" });
      else {
        await page.goto(url, { waitUntil: "domcontentloaded", timeout: 12000 });
        const link = await page
          .locator('a[href^="https://web.max.ru/"]')
          .first()
          .getAttribute("href", { timeout: 2000 })
          .catch(() => null);
        if (!link)
          return fail(
            "unknown",
            "Откройте приглашение в MAX и укажите адрес открытого чата из web.max.ru",
          );
        await page.goto(link, { waitUntil: "domcontentloaded" });
      }
    }
    const main = page.getByRole("main");
    const join = page
      .getByRole("button", {
        name: /^(Join|Subscribe|Вступить|Подписаться|Присоединиться)$/i,
      })
      .first();
    const profile = main
      .getByRole("button", { name: /^Open .+'s profile$/ })
      .first();
    await profile.or(join).first().waitFor();
    if (await join.isVisible())
      return fail("join", "Вступите в чат в MAX, затем повторите проверку");
    const id = new URL(page.url()).pathname;
    if (!/^\/-\d+$/.test(id) || (chat.id.startsWith("/-") && chat.id !== id))
      return fail("unknown", "Не удалось подтвердить ID");
    result.id = id;
    const check = await inspect(page, result);
    assertWritableChat(check.actual ?? chat.name, id);
    applyVerification(result, check);
    return result;
  } catch (error) {
    if (
      error instanceof LoadingTimeout ||
      (error instanceof Error && error.name === "TimeoutError")
    )
      throw Error(
        "MAX ещё загружает чат. Предыдущее подтверждение сохранено. Повторите проверку.",
      );
    return fail(
      "unknown",
      "Не удалось подтвердить доступ. Проверьте вход в MAX и ссылку.",
    );
  } finally {
    await page.close().catch(() => {});
    await browser.close();
  }
}
