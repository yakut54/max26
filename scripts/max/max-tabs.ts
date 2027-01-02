import type { BrowserContext, Page } from "playwright";

export const sourceTab = "max26-listings-source";
export const chatTab = (id: string) => "max26-listings-" + id.slice(1);

export async function emptyEditor(page: Page, name: string, path: string) {
  return page.evaluate(({name,path,sourceTab})=>{
    if (window.name!==name || location.pathname!==path) return false;
    if (document.querySelector('[aria-label="Delete attachment"],[role="dialog"],[aria-busy="true"]')) return false;
    const box = document.querySelector('main [role="textbox"]');
    if (!box) {
      if (path==="/") return !!document.querySelector("aside");
      // A read-only source can have no composer. Never apply this exception to a destination.
      return name===sourceTab && /^\/-\d+$/.test(path) &&
        !!document.querySelector('main button[aria-label^="Open "][aria-label$=" profile"]');
    }
    return !box.textContent?.trim() && !box.querySelector("img,[data-lexical-emoji]");
  },{name,path,sourceTab});
}

export async function servicePage(context: BrowserContext, name: string, account?: string, preferred?: string) {
  let page: Page | undefined;
  for (const candidate of context.pages()) {
    if (!candidate.url().startsWith("https://web.max.ru/")) continue;
    if (await candidate.evaluate(() => window.name) !== name) continue;
    page ??= candidate;
    if (candidate.url() === preferred) {
      page = candidate;
      break;
    }
  }
  if (page) return page;
  page = await context.newPage();
  try {
    page.setDefaultTimeout(5000);
    await page.evaluate(value => { window.name = value; }, name);
    if (account && !account.startsWith("https://max.ru/u/")) {
      await page.goto("https://web.max.ru/:settings/profile", {waitUntil:"domcontentloaded"});
      await page.getByText(account, {exact:true}).waitFor();
    }
    return page;
  } catch (error) {
    await page.close().catch(() => {});
    throw error;
  }
}

export async function openChat(
  context: BrowserContext,
  chat: { id: string; name: string },
  account?: string,
  allowEmpty = false,
  tabName = chatTab(chat.id),
) {
  const url = "https://web.max.ru" + chat.id;
  const page = await servicePage(context, tabName, account, url);
  if (page.url() !== url) {
    const path = new URL(page.url()).pathname;
    if (tabName === sourceTab) {
      const menu = page.locator('[role="dialog"].popover').filter({
        hasText: /Copy message link|Скопировать ссылку на сообщение/i,
      });
      if (await menu.count() === 1 && await menu.isVisible()) {
        await page.keyboard.press("Escape");
        await menu.waitFor({state:"hidden",timeout:2500});
      }
    }
    if (path !== "/:settings/profile" && path !== "/" && !await emptyEditor(page,tabName,path))
      throw Error("В служебной вкладке MAX есть черновик или открыто окно. Проверьте вкладку.");
    await page.goto(url, {
      waitUntil: "domcontentloaded",
    });
    await page.evaluate((name) => {
      window.name = name;
    }, tabName);
  }
  page.setDefaultTimeout(5000);
  const main = page.getByRole("main");
  await main
    .getByRole("button", {
      name: "Open " + chat.name + "'s profile",
      exact: true,
    })
    .waitFor();
  if (!allowEmpty) await main
    .locator("[data-window-chat-key] [data-bubbles-variant]")
    .first()
    .waitFor();
  const bottom = main.getByRole("button", { name: /Scroll to.*end/i });
  if (await bottom.isVisible()) await bottom.click();
  await bottom.waitFor({ state: "hidden" });
  if (new URL(page.url()).pathname !== chat.id)
    throw Error("Открыт другой чат.");
  return page;
}
