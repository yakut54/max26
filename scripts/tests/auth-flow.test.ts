import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { checkAvatarApi } from "./avatar-api.ts";
import { tmpdir } from "node:os";
import { join } from "node:path";
import pg from "pg";
import { createAuth, type MailInput } from "../auth/service.ts";
import { loginAttemptKeys } from "../auth/attempts.ts";
import { ensureSchema } from "../db/migrate.ts";
import { buildApp } from "../server/app.ts";

const connectionString = process.env.DATABASE_URL;

test("registration, login, reset, profile and session routes work together", {
  skip: !connectionString,
}, async () => {
  const schema = "auth_flow_test_" + process.pid;
  const admin = new pg.Pool({ connectionString });
  const pool = new pg.Pool({ connectionString, options: "-c search_path=" + schema });
  const dir = await mkdtemp(join(tmpdir(), "max26-avatar-"));
  const mail: MailInput[] = [];
  try {
    await admin.query("DROP SCHEMA IF EXISTS " + schema + " CASCADE");
    await admin.query("CREATE SCHEMA " + schema);
    await ensureSchema(pool);
    const auth = createAuth({ pool, dir, enqueue: async (input) => { mail.push(input); } });
    const browser = {
      health: async () => ({ database: true, worker: true }),
      snapshot: async () => ({ version: "1", value: "null" }),
      applyAdmin: async () => ({ status: 200, body: "{}" }),
      pause: async () => 204,
      resumeWorker: async () => {},
      lookupLink: async () => null,
      bannerImage: async () => null,
    };
    const { app } = buildApp({ auth, browser, startFeed: false, logger: false });
    const origin = { origin: "http://127.0.0.1:8787", "x-max26-control": "1" };
    const email = "owner@example.test";
    const password = "длинный надёжный пароль";
    try {
      const reg = await app.inject({
        method: "POST", url: "/api/auth/register", headers: origin,
        payload: { email, login: "Owner", password },
      });
      assert.equal(reg.statusCode, 201);
      assert.equal(reg.json().status, "confirmation_sent");
      const confirm = mail.find((item) => item.template === "confirm_email")!;
      assert.ok(confirm.token);

      const early = await app.inject({
        method: "POST", url: "/api/auth/login", headers: origin,
        payload: { identity: email, password },
      });
      assert.equal(early.statusCode, 403);

      const confirmRes = await app.inject({
        method: "POST", url: "/api/auth/confirm", headers: origin, payload: { token: confirm.token },
      });
      assert.equal(confirmRes.statusCode, 200);
      const twice = await app.inject({
        method: "POST", url: "/api/auth/confirm", headers: origin, payload: { token: confirm.token },
      });
      assert.equal(twice.statusCode, 400);

      for (let index = 0; index < 5; index++) {
        const wrong = await app.inject({
          method: "POST", url: "/api/auth/login", headers: origin,
          payload: { identity: email, password: "неверный пароль" },
        });
        assert.equal(wrong.statusCode, 401);
      }
      const locked = await app.inject({
        method: "POST", url: "/api/auth/login", headers: origin,
        payload: { identity: email, password },
      });
      assert.equal(locked.statusCode, 429);
      await pool.query("DELETE FROM auth_attempts WHERE key = ANY($1::text[])", [loginAttemptKeys(email, "127.0.0.1")]);

      const login = await app.inject({
        method: "POST", url: "/api/auth/login", headers: origin,
        payload: { identity: "owner", password },
      });
      assert.equal(login.statusCode, 200);
      const cookie = String(login.headers["set-cookie"]);
      assert.match(cookie, /__Host-max26_session=/);
      const sessionCookiePair = cookie.split(";")[0]!;
      const csrf = String(login.json().csrfToken);
      assert.ok(csrf.length > 20);
      const hashRows = await pool.query("SELECT token_hash FROM sessions");
      assert.notEqual(hashRows.rows[0].token_hash, sessionCookiePair.split("=")[1]);

      assert.equal((await app.inject({ method: "GET", url: "/api/auth/session" })).statusCode, 401);
      const session = await app.inject({
        method: "GET", url: "/api/auth/session", headers: { cookie: sessionCookiePair },
      });
      assert.equal(session.statusCode, 200);
      assert.equal(session.json().user.login, "owner");

      const noCsrf = await app.inject({
        method: "POST", url: "/api/profile", headers: { ...origin, cookie: sessionCookiePair },
        payload: { timezone: "Europe/Moscow" },
      });
      assert.equal(noCsrf.statusCode, 403);
      const profile = await app.inject({
        method: "POST", url: "/api/profile",
        headers: { ...origin, cookie: sessionCookiePair, "x-csrf-token": csrf },
        payload: { timezone: "Europe/Moscow", maxLink: "https://max.ru/u/profile_test" },
      });
      assert.equal(profile.statusCode, 200);
      assert.equal(profile.json().user.timezone, "Europe/Moscow");
      assert.equal(profile.json().user.maxLink, "https://max.ru/u/profile_test");
      const channel = await app.inject({
        method: "POST", url: "/api/profile",
        headers: { ...origin, cookie: sessionCookiePair, "x-csrf-token": csrf },
        payload: { maxLink: "https://max.ru/channel_test" },
      });
      assert.equal(channel.statusCode, 400);
      const badLink = await app.inject({
        method: "POST", url: "/api/profile",
        headers: { ...origin, cookie: sessionCookiePair, "x-csrf-token": csrf },
        payload: { maxLink: "javascript:alert(1)" },
      });
      assert.equal(badLink.statusCode, 400);

      const png = "data:image/png;base64," + Buffer.from(
        "89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000049454e44ae426082", "hex",
      ).toString("base64");
      const avatar = await app.inject({
        method: "POST", url: "/api/profile/avatar",
        headers: { ...origin, cookie: sessionCookiePair, "x-csrf-token": csrf },
        payload: { image: png },
      });
      assert.equal(avatar.statusCode, 200);
      assert.match(String(avatar.json().user.avatarPath), /^[a-f0-9]{32}\.png$/);
      const image = await app.inject({
        method: "GET", url: "/api/profile/avatar", headers: { cookie: sessionCookiePair },
      });
      assert.equal(image.statusCode, 200);
      assert.equal(image.headers["content-type"], "image/png");
      await checkAvatarApi(app, pool, dir, email, origin, sessionCookiePair, csrf, png, avatar.json().user.avatarPath);

      const forgot = await app.inject({
        method: "POST", url: "/api/auth/forgot", headers: origin, payload: { email: "nobody@example.test" },
      });
      assert.deepEqual(forgot.json(), { status: "sent" });
      await app.inject({ method: "POST", url: "/api/auth/forgot", headers: origin, payload: { email } });
      const resetMail = mail.find((item) => item.template === "reset_password")!;
      const reset = await app.inject({
        method: "POST", url: "/api/auth/reset", headers: origin,
        payload: { token: resetMail.token, password: "новый надёжный пароль" },
      });
      assert.equal(reset.statusCode, 200);
      assert.equal((await app.inject({
        method: "GET", url: "/api/auth/session", headers: { cookie: sessionCookiePair },
      })).statusCode, 401);

      const second = await app.inject({
        method: "POST", url: "/api/auth/login", headers: origin,
        payload: { identity: email, password: "новый надёжный пароль" },
      });
      assert.equal(second.statusCode, 200);
      const newCookie = String(second.headers["set-cookie"]).split(";")[0]!;
      const newCsrf = String(second.json().csrfToken);
      assert.equal((await app.inject({
        method: "POST", url: "/admin", headers: { ...origin, "content-type": "application/json" },
        payload: { action: "chat", revision: 1 },
      })).statusCode, 401);
      const logout = await app.inject({
        method: "POST", url: "/api/auth/logout",
        headers: { ...origin, cookie: newCookie, "x-csrf-token": newCsrf },
      });
      assert.equal(logout.statusCode, 204);
      assert.equal((await app.inject({
        method: "GET", url: "/api/auth/session", headers: { cookie: newCookie },
      })).statusCode, 401);
    } finally {
      await app.close();
    }
  } finally {
    await pool.end().catch(() => {});
    await admin.query("DROP SCHEMA IF EXISTS " + schema + " CASCADE").catch(() => {});
    await admin.end();
    await rm(dir, { recursive: true, force: true }).catch(() => {});
  }
});
