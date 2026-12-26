import type { Locator } from "playwright";

export function prohibitsLinks(text: string) {
  const lines = text.toLowerCase().split(/[\n.!?;]+/u);
  return lines.some((line) => {
    if (/без ссылок|no links|ссылки\s+строго\s+взаимно/u.test(line))
      return true;
    if (!/(?<![а-яё])ссыл(?:к|оч)|\blinks?\b/u.test(line)) return false;
    if (/не запрещен|не запрещён|не запреща|(?<!не )разреш[её]н/u.test(line))
      return false;
    return /запрещ|нельзя|не допуска|не публиковать|не размещать|не кидать|не отправлять|не разреш|под запретом|только (?:для )?админ|только взаимно|только с разрешения|banned|forbidden|not allowed/u.test(
      line,
    );
  });
}

export async function pinnedLinkRestriction(main: Locator) {
  const pins = main.getByRole("button", {
    name: /^(Pinned message|Закреплённое сообщение)$/i,
  });
  const texts = await pins.evaluateAll((buttons) =>
    buttons
      .filter((button) => !button.closest("[data-window-chat-key]"))
      .map((button) => button.parentElement?.innerText ?? ""),
  );
  return texts.some(prohibitsLinks);
}
