import assert from "node:assert/strict";
import { test } from "node:test";
import {
  exactCandidates, normalizeName, uniqueNames, subscribeToChannels, StopProcessing,
  type Candidate, type Membership, type SubscriptionUi,
} from "./subscriptions.ts";

test("normalization preserves punctuation and removes duplicate names", () => {
  assert.equal(normalizeName("  ВСЕ\u00a0  объявления! "), "все объявления!");
  assert.deepEqual(uniqueNames(["А Б", " а  б ", "А-Б"]), ["А Б", "А-Б"]);
});

test("exact matches exclude approximate names and distinguish different IDs", () => {
  const candidates: Candidate[] = [
    { name: "Канал", kind: "channel", identity: "1" },
    { name: "Канал", kind: "channel", identity: "1" },
    { name: "Канал", kind: "group", identity: "2" },
    { name: "Канал 2", kind: "channel" },
  ];
  assert.equal(exactCandidates(" канал ", candidates).length, 2);
  assert.equal(exactCandidates("Кана", candidates).length, 0);
});

test("dry run, successful join and repeat run do not duplicate actions", async () => {
  let state: Membership = "available";
  let clicks = 0;
  const ui: SubscriptionUi = {
    async verifyAccount() {},
    async search(name) { return [{ name, kind: "channel" }]; },
    async open() { return "channel"; },
    async membership() { return state; },
    async join() { clicks++; state = "joined"; },
  };
  assert.equal((await subscribeToChannels(ui, ["A"], { dryRun: true }))[0].status, "would_subscribe");
  assert.equal(clicks, 0);
  assert.equal((await subscribeToChannels(ui, ["A", "a"], { dryRun: false }))[0].status, "subscribed");
  assert.equal((await subscribeToChannels(ui, ["A"], { dryRun: false }))[0].status, "already_subscribed");
  assert.equal(clicks, 1);
});

test("ambiguous names are never opened or joined", async () => {
  const ui: SubscriptionUi = {
    async verifyAccount() {},
    async search(name) { return [{ name, kind: "channel" }, { name, kind: "group" }]; },
    async open() { assert.fail("Unexpected open"); },
    async membership() { assert.fail("Unexpected query"); },
    async join() { assert.fail("Unexpected join"); },
  };
  assert.equal((await subscribeToChannels(ui, ["A"], { dryRun: false }))[0].status, "ambiguous");
});

test("a restricted account never starts a search or changes subscriptions", async () => {
  const ui: SubscriptionUi = {
    async verifyAccount() { throw new StopProcessing("MAX Safe mode is active"); },
    async search() { assert.fail("Unexpected search"); },
    async open() { assert.fail("Unexpected open"); },
    async membership() { assert.fail("Unexpected status query"); },
    async join() { assert.fail("Unexpected join"); },
  };
  const results = await subscribeToChannels(ui, ["A", "B"], { dryRun: false });
  assert.deepEqual(results.map((result) => result.status), ["not_checked", "not_checked"]);
  assert.ok(results.every((result) => result.reason === "MAX Safe mode is active"));
});

test("uncertain click is checked once; a platform restriction stops the batch", async () => {
  let clicks = 0;
  let searchCount = 0;
  let state: Membership = "available";
  const ui: SubscriptionUi = {
    async verifyAccount() {},
    async search(name) {
      if (++searchCount === 2) throw new StopProcessing("Rate limit");
      return [{ name, kind: "channel" }];
    },
    async open() { return "channel"; },
    async membership() { return state; },
    async join() { clicks++; state = "joined"; throw new Error("Timeout"); },
  };
  const result = await subscribeToChannels(ui, ["A", "B", "C"], { dryRun: false });
  assert.deepEqual(result.map((row) => row.status), ["subscribed", "error", "not_checked"]);
  assert.equal(clicks, 1);
  assert.equal(searchCount, 2);
});
