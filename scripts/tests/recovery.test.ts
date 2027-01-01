import { test } from "node:test";
import assert from "node:assert/strict";
import { browserInterrupted, canResumeBrowser, isolatePending } from "../scheduler/recovery.ts";
import { detectFailure } from "../monitor.ts";
import { fixture } from "./independent-fixture.ts";
import { errorLabel } from "../events/event-model.ts";
import { chromium } from "playwright";
import { publicationTab } from "../mailings/publication-tab.ts";

test("a closed mailing tab is restored once and an open source tab is preserved", {
  skip: !process.env.MAX26_BROWSER_TEST,
}, async () => {
  const browser = await chromium.launch(process.env.MAX26_BROWSER_TEST === "chrome" ? { channel: "chrome" } : {});
  try {
    const context = await browser.newContext();
    await context.route("**/*", route => route.fulfill({ contentType: "text/html", body: "<main>MAX</main>" }));
    const source = await context.newPage();
    await source.goto("https://web.max.ru/-1");
    await source.evaluate(() => { window.name = "max26-listings-source"; });
    const first = await publicationTab(browser, true);
    assert.equal(first.restored, true);
    assert.equal((await publicationTab(browser, true)).page, first.page);
    await first.page.close();
    await assert.rejects(publicationTab(browser, false), /Expected one MAX tab/);
    const restored = await publicationTab(browser, true);
    assert.equal(restored.restored, true);
    assert.equal(context.pages().length, 2);
    assert.equal(source.isClosed(), false);
    const another = await context.newPage();
    await another.goto("https://web.max.ru/-2");
    await assert.rejects(publicationTab(browser, true), /Expected one MAX tab/);
    assert.equal(context.pages().length, 3);
  } finally {
    await browser.close();
  }
});

test("only a recorded browser interruption can restart a stopped schedule automatically", () => {
  const { state } = fixture();
  state.run = { status: "stopped", continuous: true, end: 1000, browserFailure: true };
  assert.equal(canResumeBrowser(state, 1000, 1, false), true);
  assert.equal(canResumeBrowser(state, 1000, 1, true), false);
  assert.equal(canResumeBrowser(state, 1000, 1000, false), false);
  delete state.run.browserFailure;
  assert.equal(canResumeBrowser(state, 1000, 1, false), false);
  for (const reason of ["Page crashed", "Target closed", "Browser disconnected"]) {
    assert.equal(browserInterrupted(Error(reason)), true);
  }
  assert.equal(browserInterrupted(Error("MAX access interrupted")), false);
  assert.equal(browserInterrupted(Error("Emergency stop")), false);
  assert.equal(errorLabel(Error("Page crashed")), "Аварийное завершение вкладки MAX");
  assert.equal(errorLabel(Error("Browser disconnected")), "Потеряна связь с Chromium");
});

test("restart after the click isolates just the affected chat without repeating the send", async () => {
  const { state, dual, config, adapter, run, sent } = fixture();
  config.chats.push({ ...config.chats[0], id: "/-2", name: "two", url: "https://web.max.ru/-2" });
  for (const campaign of config.campaigns) campaign.targets.push("/-2");
  state.run = { status: "running", continuous: true, end: 1000000 };
  state.journal = [];
  const send = adapter.send;
  let attempts = 0;
  adapter.send = async () => {
    attempts++;
    throw Error("Target closed");
  };
  await assert.rejects(run(61000), /Target closed/);
  state.run.status = "stopped";
  state.run.browserFailure = true;
  assert.equal(state.pending, "/-1");
  assert.equal(dual.pending, 1);
  assert.equal(isolatePending(state), "/-1");
  assert.equal(isolatePending(state), undefined);
  assert.equal(state.reviews?.["/-1"].automatic, true);
  assert.equal(state.reviews?.["/-1"].version, "a");
  assert.equal(state.pending, undefined);
  assert.equal(dual.pending, undefined);
  adapter.send = async (chat, campaign, allowed) => {
    assert.equal(chat.id, "/-2");
    return send(chat, campaign, allowed);
  };
  await run(120000);
  assert.equal(attempts, 1);
  assert.ok(sent.length > 0);
  assert.ok(state.journal.every(row => row.chatId === "/-2"));
});

test("a missing receipt cannot unlock an incomplete pending operation", () => {
  const { state, dual } = fixture();
  state.run = { status: "stopped", continuous: true, end: 1000 };
  state.pending = "/-1";
  state.journal = [];
  dual.pending = 1;
  assert.equal(isolatePending(state), undefined);
  assert.equal(state.pending, "/-1");
});

test("monitor distinguishes browser, database and worker outages from intentional pauses", () => {
  const status = { active: true, paused: false, stopped: false, age: 59999, running: true };
  const health = { worker: true, database: true };
  assert.equal(detectFailure(status, health), undefined);
  assert.match(detectFailure(status)!, /браузера/);
  assert.match(detectFailure(status, { ...health, database: false })!, /PostgreSQL/);
  assert.match(detectFailure(status, { ...health, worker: false })!, /остановлен/);
  assert.match(detectFailure({ ...status, age: 60000 }, health)!, /не отвечает/);
  assert.equal(detectFailure({ ...status, paused: true }), undefined);
  assert.equal(detectFailure({ ...status, stopped: true }), undefined);
  assert.equal(detectFailure({ ...status, active: false }), undefined);
});
