import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { initialAutopost } from "../autopost/autopost-defaults.ts";
import { originalMessageUrl } from "../max/post-ref.ts";
import {
  compactAutopostTabs,
  editorIssue,
} from "../autopost/autopost-target.ts";
import { postKey, resolvePostKey } from "../autopost/autopost-post.ts";
import { chatTab, servicePage, sourceTab } from "../max/max-tabs.ts";
import { matchingMessage } from "../max/max-editor.ts";
import type { BrowserContext } from "playwright";
import { db } from "../db/catalog.ts";
import { time, config, listing } from "./autopost-fixture.ts";
import { inListingWindow, sourceOrder } from "../autopost/autopost-listing.ts";
import type { AutoEntry } from "../autopost/autopost-model.ts";

test("autopost accepts only messages from 05:00 of the current Novosibirsk day", () => {
  const at = Date.parse("2027-01-01T05:00:00+07:00");
  const now = at + 3600000;
  assert.equal(inListingWindow(at - 1, now), false);
  assert.equal(inListingWindow(at, now), true);
  assert.equal(inListingWindow(now, now), true);
  assert.equal(inListingWindow(now + 1, now), false);
  assert.equal(inListingWindow(undefined, now), false);
  assert.equal(inListingWindow(at - 6 * 3600000, now), false);
  assert.equal(inListingWindow(at, at + 19 * 3600000), false);
});

test("listing searches rotate after the last confirmed source and wrap to the first", () => {
  const sources = config.sources;
  const entries: AutoEntry[] = [];
  for (let i = 0; i < 8; i++) {
    const order = sourceOrder(sources, entries);
    assert.equal(order[0], sources[i % sources.length]);
    assert.equal(new Set(order).size, sources.length);
    entries.unshift(listing(order[0], i));
  }
});

test("only confirmed listings advance the order, including when an earlier chat was skipped", () => {
  const [a, b, c, d] = config.sources;
  const last = listing(b, 1);
  const history: AutoEntry[] = [
    {...listing(a, 5), state: "pending"},
    {...listing(d, 4), state: "cancelled"},
    {...last, id: 3, kind: "image", plannedKind: "listing"},
    {...last, id: 2, kind: "link", plannedKind: "listing"},
    last,
  ];
  assert.deepEqual(sourceOrder([a, b, c, d], history), [c, d, a, b]);
  assert.deepEqual(sourceOrder([a, {...b, paused:true}, {...c, paused:true}, d], history), [d, a]);
  assert.deepEqual(sourceOrder([d, a, c], history), [d, a, c]);
  assert.deepEqual(sourceOrder([{...a, paused:true}], history), []);
});

test("reuse the channel tab after MAX returns to its home page and keep one source reader", async () => {
  const tabs = [
    { name: "", path: "/", empty: true },
    { name: chatTab(config.target.id), path: "/", empty: true },
    { name: chatTab(config.target.id), path: "/", empty: true },
    ...config.sources.map((source) => ({
      name: chatTab(source.id),
      path: source.id,
      empty: true,
    })),
    { name: chatTab(config.target.id), path: config.target.id, empty: false },
  ].map((tab) => ({
    ...tab,
    closed: false,
    url: () => "https://web.max.ru" + tab.path,
    async evaluate(_fn: unknown, arg?: unknown) {
      if (typeof arg === "string") this.name = arg;
      return arg === undefined ? this.name : this.empty;
    },
    async close() {
      this.closed = true;
    },
  }));
  const context = {
    pages: () => tabs.filter((tab) => !tab.closed),
    newPage: () => assert.fail("Unexpected tab"),
  } as unknown as BrowserContext;
  await compactAutopostTabs(context, config);
  assert.equal(context.pages().length, 3);
  assert.equal(tabs[0].closed, false);
  const target = tabs.at(-1)!;
  assert.equal(target.closed, false);
  target.path = "/";
  for (let i = 0; i < 10; i++) {
    assert.equal(
      await servicePage(context, chatTab(config.target.id), "Y"),
      target,
    );
    assert.equal(await servicePage(context, sourceTab, "Y"), tabs[3]);
  }
  assert.equal(context.pages().length, 3);
});

test("channel preparation distinguishes blocked editing and drafts without clearing user content", () => {
  assert.match(editorIssue(false, 0, "", true)!, /недоступен для ввода/);
  assert.match(editorIssue(true, 1, "", true)!, /вложением/);
  assert.match(editorIssue(true, 0, "draft", false)!, /текстовый черновик/);
  assert.equal(editorIssue(true, 0, "draft", true), undefined);
  assert.equal(editorIssue(true, 0, "", true), undefined);
});

test("a local message key needs the exact public link, even for identical captions", async () => {
  const url = config.links[0];
  const messages = ["-1", "-2"].map((key) => ({
    key,
    text: "Объявление",
    forwarded: false,
    images: ["photo"],
  }));
  const copy = async (key: string) => (key === "-1" ? config.links[1] : url);
  assert.equal(await resolvePostKey(url, messages, "Объявление", copy), "-2");
  await assert.rejects(
    resolvePostKey(url, messages, "Объявление", async () => config.links[1]),
    /не удалось подтвердить/,
  );
  assert.equal(
    await resolvePostKey(
      url,
      [{ ...messages[0], key: postKey(url) }],
      "",
      async () => assert.fail(),
    ),
    postKey(url),
  );
});

test("the configured links match the approved list and resolve to distinct MAX post keys", async () => {
  const plan = await readFile(
    new URL("../../PLAN.md", import.meta.url),
    "utf8",
  );
  const urls = plan
    .split("### Ссылки на публикации нашего канала")[1]
    .match(/https:\/\/max.ru\/channel_gruzidogruzipereezdKrai\/[\w-]+/g);
  assert.deepEqual(config.links, urls);
  assert.equal(new Set(config.links.map(postKey)).size, 20);
  assert.equal(postKey(config.greeting), "117821392097463516");
  assert.throws(() => postKey("https://example.org/post/AaKV7o7pTNw"));
  assert.equal(config.sources.length, 4);
  assert.equal(initialAutopost().status, "draft");
});

test("a channel receipt must be new, unique and match the text and image count", () => {
  const sentAt = time("08:02:53");
  const post = {
    key: "source",
    text: "Доброе утро",
    forwarded: false,
    images: ["source.jpg"],
  };
  const receipt = {
    ...post,
    key: "published",
    at: sentAt + 1000,
    images: ["channel.jpg"],
  };
  assert.equal(
    matchingMessage([receipt], post, new Set(), sentAt),
    receipt.key,
  );
  assert.equal(
    matchingMessage([receipt], post, new Set([receipt.key]), sentAt),
    undefined,
  );
  assert.equal(
    matchingMessage([{ ...receipt, at: sentAt - 1 }], post, new Set(), sentAt),
    undefined,
  );
  assert.equal(
    matchingMessage([{ ...receipt, images: [] }], post, new Set(), sentAt),
    undefined,
  );
  assert.equal(
    matchingMessage(
      [receipt, { ...receipt, key: "another" }],
      post,
      new Set(),
      sentAt,
    ),
    undefined,
  );
});

test("original links preserve the full MAX message ID and reject invalid inputs", () => {
  const id = "117855766105256880";
  const chat = "/-70946073315842";
  const url = originalMessageUrl(chat, id)!;
  assert.equal(url, "https://max.ru/c/-70946073315842/AaK1MeFvc7A");
  assert.equal(
    Buffer.from(url.split("/").at(-1)!, "base64url")
      .readBigUInt64BE()
      .toString(),
    id,
  );
  assert.equal(originalMessageUrl(chat, "-1798336241977"), undefined);
  assert.equal(originalMessageUrl(chat, "18446744073709551616"), undefined);
  assert.equal(originalMessageUrl("/other", id), undefined);
});

test.after(async () => db.end());
