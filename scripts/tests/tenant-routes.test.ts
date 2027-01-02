import test from "node:test";
import assert from "node:assert/strict";
import { buildApp } from "../server/app.ts";
import type { AuthApi } from "../auth/service.ts";
import type { BrowserApi } from "../server/browser-client.ts";
import { runWithWorkspace } from "../db/workspace.ts";
import { autoTiming } from "../autopost/autopost-model.ts";
import { postKey } from "../autopost/autopost-post.ts";

const workspace = (id: string) => "u-" + id.repeat(20);
const link = (id: string) => "https://max.ru/u/" + id;
const hash = (id: string) => id.repeat(64);

test("sessions select their own browser, report, journal, pause and media", async () => {
  const calls: string[] = [];
  const auth = {
    resolveSession: async (id: string) => ["a", "b", "c"].includes(id)
      ? { sessionId: id, user: { workspace: workspace(id), maxLink: link(id) }, csrfSecret: id }
      : null,
  } as AuthApi;
  const browserFor = (key: string): BrowserApi => {
    const id = key.slice(-1);
    const report = {
      config: { account: link(id), revision: 1, campaigns: [{ version: hash(id) }], chats: [] },
      chats: [{ id: "/-42", entries: [{ ref: hash(id), postUrl: "https://max.ru/c/-42/" + id }] }],
      dual: {}, workerOnline: true,
    };
    return {
      connect: async expected => ({ status: expected === link(id) && id !== "c" ? "ready" : "mismatch" }),
      health: async () => ({ worker: true, database: true }),
      snapshot: async () => ({ version: "1", value: JSON.stringify(report) }),
      applyAdmin: async () => ({ status: 200, body: JSON.stringify({ journal: id }) }),
      pause: async () => { calls.push(id); return 204; },
      resumeWorker: async () => {},
      lookupLink: async () => null,
      bannerImage: async () => ({ bytes: Buffer.from(id), type: "image/png" }),
    };
  };
  const { app } = buildApp({ auth, browserFor, startFeed: false, logger: false });
  const request = (id: string, url: string, payload?: object) => app.inject({
    method: payload ? "POST" : "GET", url, payload,
    headers: { cookie: "max26_session=" + id, origin: "http://127.0.0.1:8787",
      "x-max26-control": "1", "x-csrf-token": id, "x-max26-workspace": workspace("b") },
  });
  const log = { action: "eventLog", filter: { scope: "", query: "", level: "", page: 1 } };
  try {
    assert.equal((await request("a", "/admin", log)).statusCode, 403);
    assert.equal((await request("c", "/api/max/connect", {})).json().status, "mismatch");
    assert.equal((await request("c", "/admin", log)).statusCode, 403);
    await Promise.all(["a", "b"].map(async id => {
      const other = id === "a" ? "b" : "a";
      assert.equal((await request(id, "/api/max/connect", { workspace: workspace(other) })).json().status, "ready");
      assert.equal((await request(id, "/admin", log)).json().journal, id);
      assert.equal((await request(id, "/banner/" + hash(id))).body, id);
      assert.equal((await request(id, "/banner/" + hash(other))).statusCode, 404);
      assert.equal((await request(id, "/post/" + hash(other))).statusCode, 404);
      assert.equal((await request(id, "/post/" + hash(id))).headers.location, "https://max.ru/c/-42/" + id);
    }));
    assert.equal((await request("a", "/pause/all", {})).statusCode, 204);
    assert.deepEqual(calls, ["a"]);
  } finally {
    await app.close();
  }
});

test("a new channel has no inherited daily posts and accepts its own MAX links", () => {
  const now = Date.UTC(2027, 0, 2, 1, 2);
  const timing = autoTiming({
    status: "active", target: { id: "/-1", name: "Канал" }, sources: [], links: [],
    greeting: "", cycle: ["listing"],
  }, { slot: 0, nextAt: 0 }, now, 0);
  assert.equal(timing.kind, "listing");
  assert.equal(timing.greeting, Infinity);
  const url = "https://max.ru/other_channel/AaKV7o7pTNw";
  assert.throws(() => postKey(url));
  assert.equal(runWithWorkspace(workspace("a"), () => postKey(url)), "117821392097463516");
});
