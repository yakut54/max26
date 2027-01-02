import test from "node:test";
import assert from "node:assert/strict";
import { buildApp } from "../server/app.ts";
import type { AuthApi } from "../auth/service.ts";
import type { BrowserApi } from "../server/browser-client.ts";
import { allowedOrigins, trustedProxies, validControlRequest } from "../server/config.ts";

function fakeBrowser(overrides: Partial<BrowserApi> = {}): BrowserApi {
  return {
    health: async () => ({ database: true, worker: true }),
    snapshot: async () => ({ version: "1", value: "null" }),
    applyAdmin: async () => ({ status: 200, body: JSON.stringify({ ok: true }) }),
    pause: async () => 204,
    resumeWorker: async () => {},
    lookupLink: async () => null,
    bannerImage: async () => null,
    ...overrides,
  };
}

function fakeAuth(): AuthApi {
  const user = {
    id: "00000000-0000-0000-0000-000000000001",
    email: "owner@example.test",
    login: "owner",
    workspace: "max26-Y",
    timezone: "Asia/Novosibirsk",
    maxLink: null,
    avatarPath: null,
    confirmed: true,
    createdAt: new Date(0).toISOString(),
  };
  return {
    resolveSession: async (token: string) => token === "test-session"
      ? { sessionId: "session", user, csrfSecret: "csrf" } : null,
  } as unknown as AuthApi;
}

const sessionHeaders = { cookie: "__Host-max26_session=test-session", "x-csrf-token": "csrf" };

test("versioned banners reuse the browser cache only while the campaign owns them", async () => {
  const version = "a".repeat(64);
  let calls = 0;
  const { app, feed } = buildApp({ auth: fakeAuth(), startFeed: false, logger: false, browser: fakeBrowser({
    bannerImage: async () => {
      calls++;
      return { bytes: Buffer.from("banner"), type: "image/png" };
    },
  }) });
  const url = "/banner/" + version;
  try {
    const config = { campaigns: [{ version }] };
    feed.state.latest = { config } as NonNullable<typeof feed.state.latest>;
    assert.equal((await app.inject({ url })).statusCode, 401);
    const first = await app.inject({ url, headers: sessionHeaders });
    assert.equal(first.statusCode, 200);
    assert.match(String(first.headers["cache-control"]), /private/);
    assert.equal(first.headers.etag, '"' + version + '"');
    const headers = { ...sessionHeaders, "if-none-match": String(first.headers.etag) };
    const second = await app.inject({ url, headers });
    assert.equal(second.statusCode, 304);
    assert.equal(second.body, "");
    config.campaigns.length = 0;
    assert.equal((await app.inject({ url, headers })).statusCode, 404);
    assert.equal(calls, 1);
  } finally {
    await app.close();
  }
});

test("health and ready routes report process, database and worker state", async () => {
  const { app } = buildApp({ auth: fakeAuth(), browser: fakeBrowser(), startFeed: false, logger: false });
  try {
    const health = await app.inject({ method: "GET", url: "/health" });
    assert.equal(health.statusCode, 200);
    assert.deepEqual(health.json(), { status: "ok" });

    const ready = await app.inject({ method: "GET", url: "/ready" });
    assert.equal(ready.statusCode, 200);
    assert.deepEqual(ready.json(), { status: "ready", database: true, worker: true });

    const { app: down } = buildApp({
      auth: fakeAuth(),
      browser: fakeBrowser({ health: async () => ({ database: true, worker: false }) }),
      startFeed: false,
      logger: false,
    });
    try {
      const notReady = await down.inject({ method: "GET", url: "/ready" });
      assert.equal(notReady.statusCode, 503);
      assert.deepEqual(notReady.json(), { status: "not_ready", database: true, worker: false });
    } finally {
      await down.close();
    }
  } finally {
    await app.close();
  }
});

test("admin and control routes check origin, control header and zod body", async () => {
  const calls: unknown[] = [];
  const { app } = buildApp({
    auth: fakeAuth(),
    browser: fakeBrowser({
      applyAdmin: async (body) => { calls.push(body); return { status: 200, body: JSON.stringify({ ok: true }) }; },
    }),
    startFeed: false,
    logger: false,
  });
  try {
    const control = { origin: "http://127.0.0.1:8787", "x-max26-control": "1" };
    const noHeader = await app.inject({
      method: "POST", url: "/admin", payload: { action: "chat", revision: 1 },
      headers: { origin: "http://127.0.0.1:8787", ...sessionHeaders },
    });
    assert.equal(noHeader.statusCode, 403);

    const noSession = await app.inject({
      method: "POST", url: "/admin", payload: { action: "chat", revision: 1 },
      headers: control,
    });
    assert.equal(noSession.statusCode, 401);

    const badOrigin = await app.inject({
      method: "POST", url: "/admin", payload: { action: "chat", revision: 1 },
      headers: { origin: "https://evil.example", "x-max26-control": "1", ...sessionHeaders },
    });
    assert.equal(badOrigin.statusCode, 403);

    const badBody = await app.inject({
      method: "POST", url: "/admin", payload: { action: "chat" },
      headers: { ...control, ...sessionHeaders },
    });
    assert.equal(badBody.statusCode, 400);

    const ok = await app.inject({
      method: "POST", url: "/admin", payload: { action: "chat", revision: 2 },
      headers: { ...control, ...sessionHeaders },
    });
    assert.equal(ok.statusCode, 200);
    assert.deepEqual(ok.json(), { ok: true });
    assert.equal(calls.length, 1);

    const request = (payload: object) => app.inject({
      method: "POST", url: "/admin", payload, headers: { ...control, ...sessionHeaders },
    });
    const commands = [
      { action: "autopostEntryPreview", entryId: 1 },
      { action: "autopostLinkPreview", url: "https://max.ru/channel_gruzidogruzipereezdKrai/AaKV7o7pTNw" },
      { action: "eventLog", filter: { scope: "", level: "", query: "", page: 1 } },
      { action: "mailingReview", review: { chatId: "/-123", campaign: 1, at: 123, choice: "check" } },
    ];
    for (const command of commands) {
      assert.equal((await request(command)).statusCode, 200);
    }
    assert.equal((await request({ action: "autopostEntryPreview", entryId: 0 })).statusCode, 400);
    assert.equal((await request({ action: "autopostLinkPreview" })).statusCode, 400);
    assert.equal((await request({ action: "autopostSettings", cycle: ["image"] })).statusCode, 400);
    assert.deepEqual(calls.slice(1), commands);

    const badScope = await app.inject({
      method: "POST", url: "/pause/zero",
      headers: { ...control, ...sessionHeaders },
    });
    assert.equal(badScope.statusCode, 400);
  } finally {
    await app.close();
  }
});

test("control requests require the configured public origin or local development origin", () => {
  const previous = { APP_URL: process.env.APP_URL, NODE_ENV: process.env.NODE_ENV };
  try {
    process.env.NODE_ENV = "production";
    process.env.APP_URL = "https://max26.exali54.ru";
    assert.deepEqual([...allowedOrigins()], ["https://max26.exali54.ru"]);
    assert.equal(validControlRequest({ origin: "https://max26.exali54.ru", "x-max26-control": "1" }), true);
    assert.equal(validControlRequest({ origin: "http://127.0.0.1:8787", "x-max26-control": "1" }), false);
    process.env.NODE_ENV = "development";
    assert.equal(validControlRequest({ origin: "http://127.0.0.1:8787", "x-max26-control": "1" }), true);
    process.env.TRUST_PROXY = "127.0.0.1, 172.18.0.2";
    assert.deepEqual(trustedProxies(), ["127.0.0.1", "172.18.0.2"]);
  } finally {
    if (previous.APP_URL === undefined) delete process.env.APP_URL;
    else process.env.APP_URL = previous.APP_URL;
    if (previous.NODE_ENV === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = previous.NODE_ENV;
    delete process.env.TRUST_PROXY;
  }
});
