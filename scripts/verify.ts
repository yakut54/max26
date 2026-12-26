import { chromium, type Page } from "playwright";
import type { Destination, Verification } from "./admin-model.ts";
import { prohibitsLinks } from "./pinned-rules.ts";
import { assertWritableChat } from "./read-only-sources.ts";
import { waitForChat, waitForContent, LoadingTimeout } from "./max-ready.ts";

export function maxUrl(input: string) {
  const url = new URL(input);
  if (
    url.protocol !== "https:" ||
    url.username ||
    url.password ||
    url.port ||
    !(
      (url.hostname === "web.max.ru" && /^\/-\d+$/.test(url.pathname)) ||
      (url.hostname === "max.ru" && /^\/(join\/)?[\w-]+\/?$/.test(url.pathname))
    )
  )
    throw Error("Нужна ссылка max.ru или web.max.ru на чат");
  return url.origin + url.pathname;
}

const conditional =
  /согласова|с разрешения|только через|(?<!бес)платн(?:о|ая|ые)|взаимно|только админ|раз(?:а)?\s+в\s+(?:день|сутки)/i;
export function rulesFor(
  description: string,
  pins: string[],
  incomplete: boolean,
) {
  const text = [description, ...pins].join("\n");
  const fragments = text.toLowerCase().split(/[.!?;\n]+/u);
  const ban = fragments.some(
    (line) =>
      /реклам|самопиар|пиар/u.test(line) &&
      /запрещ|нельзя|под запретом|без реклам|не разреш|удаля|бан за/u.test(
        line,
      ) &&
      !/не запрещ/u.test(line),
  );
  const blocked = ban || prohibitsLinks(text);
  const allowAds = /реклам[ауые]?\s+разреш|разрешена реклама/iu.test(text);
  const allowLinks = /ссылки\s+разреш|разрешены ссылки/iu.test(text);
  if (blocked) return "restricted";
  if (conditional.test(text)) return "review";
  return !incomplete && allowAds && allowLinks ? "ready" : "review";
}

export function approvedAfterCheck(chat: Destination, check: Verification) {
  if (check.status === "ready") return true;
  if (check.status !== "review") return false;
  if (chat.manuallyApproved) {
    const text = [check.description, ...check.pins].join("\n");
    return !conditional.test(text) || sameRules(chat.check, check);
  }
  if (!chat.approved) return false;
  if (chat.check.status === "existing") {
    return (
      !check.incomplete &&
      !conditional.test([check.description, ...check.pins].join("\n"))
    );
  }
  return sameRules(chat.check, check);
}

const localDate = new Intl.DateTimeFormat("ru-RU", {
  timeZone: "Asia/Novosibirsk",
});
export function needsDailyCheck(check: Verification, now: number) {
  return !check.at || localDate.format(check.at) !== localDate.format(now);
}

export function applyVerification(chat: Destination, check: Verification) {
  chat.approved = approvedAfterCheck(chat, check);
  if (
    check.status === "restricted" ||
    (check.status === "review" && !chat.approved)
  )
    chat.manuallyApproved = false;
  chat.check = check;
}

export async function readRules(page: Page, expectPin = false) {
  const main = page.getByRole("main");
  const profile = main
    .getByRole("button", { name: /^Open .+'s profile$/ })
    .first();
  const pin = main
    .getByRole("button", { name: /^(Pinned message|Закреплённое сообщение)$/i })
    .first();
  const pins: string[] = [];
  let incomplete = false;
  await profile.click();
  const back = page
    .getByRole("button", { name: "Go back", exact: true })
    .last();
  let description = "";
  try {
    const panel = page.locator(".page.absolute").last();
    await panel.waitFor({ timeout: 5000 });
    await waitForContent(panel, "profile");
    const field = page
      .getByText(/^(Description|Описание)$/)
      .last()
      .locator("..")
      .locator("p");
    description = (await field.allTextContents()).join("\n").trim();
  } finally {
    await back.click();
    await profile.waitFor();
  }
  await waitForContent(main, "chat", expectPin);
  if (await pin.isVisible()) {
    const bar = pin.locator("..");
    const total = Number(
      await bar
        .locator("[data-total]")
        .first()
        .getAttribute("data-total", { timeout: 1000 })
        .catch(() => 1),
    );
    incomplete = total > 20;
    for (let i = 0; i < Math.min(total || 1, 20); i++) {
      await waitForContent(bar, "pin");
      const preview =
        (await bar
          .locator(".preview")
          .first()
          .textContent({ timeout: 1200 })) ?? "";
      const normalized = preview.trim().replace(/\s+/g, " ");
      if (
        !normalized ||
        /^(Photo|Image|Video|Фото|Видео)$|…$|\.\.\.$/i.test(normalized)
      )
        incomplete = true;
      if (normalized) pins.push(normalized);
      if (total <= 1) break;
      await pin.click();
    }
    if (new Set(pins).size !== total) incomplete = true;
  }
  return { description, pins: [...new Set(pins)].sort(), incomplete };
}

export function sameRules(
  a: Verification,
  b: Pick<Verification, "description" | "pins" | "incomplete">,
) {
  const normalize = (text: string) => text.replace(/\s+/g, " ").trim();
  return (
    normalize(a.description) === normalize(b.description) &&
    a.incomplete === b.incomplete &&
    JSON.stringify(a.pins.map(normalize).sort()) ===
      JSON.stringify(b.pins.map(normalize).sort())
  );
}

export async function inspect(page: Page, chat: Destination) {
  const main = page.getByRole("main");
  const profile = main
    .getByRole("button", { name: /^Open .+'s profile$/ })
    .first();
  const actual = (await profile.getAttribute("aria-label"))?.slice(5, -10);
  const box = main.getByRole("textbox");
  const upload = main.getByRole("button", { name: "Upload file", exact: true });
  await waitForChat(page, chat.id, chat.check.pins.length > 0);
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
    await page.getByText(account, { exact: true }).waitFor();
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
