import { test } from "node:test";
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { findListing } from "../autopost/autopost-listing.ts";
import { chooseMaterial } from "../autopost/autopost-max.ts";
import { chatTab, sourceTab } from "../max/max-tabs.ts";
import { config } from "./autopost-fixture.ts";

const browserOptions = { skip: !process.env.MAX26_BROWSER_TEST };
const unavailable = "<button>Leave and report</button>";
const listing = '<div data-window-chat-key="-' + Date.now() + '">' +
  '<div data-bubbles-variant="incoming" data-message-markup>Из Кызыла в Абакан едет 1 пассажир 89230000000</div></div>';

async function withTabs(run: (context: import("playwright").BrowserContext, checks: string[]) => Promise<void>,
  first: string, second = listing) {
  const browser = await chromium.launch(process.env.MAX26_BROWSER_TEST === "chrome" ? {channel:"chrome"} : {});
  try {
    const context = await browser.newContext();
    const [one, two] = config.sources;
    const target = config.target;
    await context.route("**/*", async route => {
      const path = new URL(route.request().url()).pathname;
      const chat = [target, one, two].find(item => item.id === path);
      if (!chat) return route.abort();
      const body = path === target.id ? '<div data-window-chat-key="1"><div data-bubbles-variant="outgoing" data-message-markup>Тест</div></div>' +
        '<div role="textbox" contenteditable="true"></div>' :
        path === one.id ? first : second;
      await route.fulfill({contentType:"text/html; charset=utf-8",body:'<main><button aria-label="Open ' +
        chat.name + "'s profile" + '"></button>' + body + '</main>'});
    });
    for (const [chat, name] of [[target,chatTab(target.id)],[one,sourceTab]] as const) {
      const page = await context.newPage();
      await page.goto("https://web.max.ru" + chat.id);
      await page.evaluate(value => { window.name = value; }, name);
    }
    await run(context, []);
    assert.equal(context.pages().length, 2);
  } finally {
    await browser.close();
  }
}

const settings = {...config, sources:config.sources.slice(0, 2), listingReplacement:"image" as const};

test("an inaccessible source is logged and the next chat is read in the same tab", browserOptions, async () => {
  await withTabs(async (context, checks) => {
    const report = {checks, unavailable:0};
    const result = await findListing(context, settings, [], "Y", false, report);
    assert.equal(result?.source, "https://web.max.ru" + settings.sources[1].id, checks.join("\n"));
    assert.equal(report.unavailable, 1);
    assert.match(checks[0], /Выйти и пожаловаться.*Загрузка истории.*Строк истории в MAX 0.*Проверено 0.*Следующий чат/);
    assert.match(checks[1], /Выбрано объявление.*Проверено 1/);
  }, unavailable);
});

test("a timeout on the first chat does not prevent checking the second", browserOptions, async () => {
  await withTabs(async (context, checks) => {
    const result = await findListing(context, settings, [], "Y", false, {checks,unavailable:0});
    assert.equal(result?.source, "https://web.max.ru" + settings.sources[1].id, checks.join("\n"));
    assert.match(checks[0], /Истекло время ожидания MAX.*Загрузка истории.*Следующий чат/);
  }, "");
});

test("a draft prevents moving away from a source", browserOptions, async () => {
  await withTabs(async (context, checks) => {
    await assert.rejects(findListing(context, settings, [], "Y", false, {checks,unavailable:0}), /черновик/);
    assert.equal(await context.pages()[1].getByRole("textbox").innerText(), "Черновик");
  }, listing.replace("пассажир 89230000000","пассажир") + '<div role="textbox">Черновик</div>');
});

test("an incomplete search does not trigger a replacement", browserOptions, async () => {
  await withTabs(async (context, checks) => {
    const report = {checks,unavailable:0};
    assert.equal(await chooseMaterial(context,settings,"listing",[],"Y",false,undefined,report), undefined);
    assert.equal(report.unavailable,2);
    assert.equal(checks.length,2);
  }, unavailable, unavailable);
});
