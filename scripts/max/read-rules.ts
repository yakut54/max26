import { type Page } from "playwright";
import { waitForContent } from "./max-ready.ts";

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
    let previousPin: string | undefined;
    for (let i = 0; i < Math.min(total || 1, 20); i++) {
      const {text:preview} = await waitForContent(bar, "pin", false, previousPin);
      if (!preview) throw Error("Не удалось прочитать закреплённое сообщение.");
      previousPin = preview;
      const normalized = preview.trim().replace(/\s+/g, " ");
      if (
        !normalized ||
        /^(Photo|Image|Video|Фото|Видео)$|…$|\.\.\.$/i.test(normalized)
      )
        incomplete = true;
      if (normalized) pins.push(normalized);
      if (i+1 >= Math.min(total || 1,20)) break;
      await pin.click();
    }
    if (new Set(pins).size !== total) incomplete = true;
  }
  return { description, pins: [...new Set(pins)].sort(), incomplete };
}
