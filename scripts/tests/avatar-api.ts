import assert from "node:assert/strict";
import { mkdir, readdir, rm, stat } from "node:fs/promises";
import { join } from "node:path";
import type { FastifyInstance } from "fastify";
import type pg from "pg";

export async function checkAvatarApi(app: FastifyInstance, pool: pg.Pool, dir: string, email: string,
  origin: Record<string, string>, sessionCookiePair: string, csrf: string, png: string, first: string) {
  const headers = { ...origin, cookie: sessionCookiePair, "x-csrf-token": csrf };
  const url = "/api/profile/avatar";
  const replaced = await app.inject({ method: "POST", url, headers, payload: { image: png } });
  const current = replaced.json().user.avatarPath;
  assert.equal(replaced.statusCode, 200);
  assert.notEqual(first, current);
  await assert.rejects(stat(join(dir, first)), { code: "ENOENT" });
  assert.deepEqual(await readdir(dir), [current]);
  assert.equal((await app.inject({ method: "DELETE", url, headers: origin })).statusCode, 401);
  assert.equal((await app.inject({ method: "DELETE", url, headers: { ...origin, cookie: sessionCookiePair } })).statusCode, 403);
  assert.equal((await app.inject({ method: "DELETE", url: url + "?v=" + first, headers })).statusCode, 409);
  assert.deepEqual(await readdir(dir), [current]);
  const removed = await app.inject({ method: "DELETE", url, headers });
  assert.equal(removed.statusCode, 200);
  assert.equal(removed.json().user.avatarPath, null);
  assert.deepEqual(await readdir(dir), []);
  assert.equal((await app.inject({ method: "GET", url, headers })).statusCode, 404);
  assert.equal((await app.inject({ method: "DELETE", url, headers })).statusCode, 200);

  const blocked = "b".repeat(32) + ".png";
  await mkdir(join(dir, blocked));
  await pool.query("UPDATE users SET avatar_path=$1 WHERE email=$2", [blocked, email]);
  assert.equal((await app.inject({ method: "DELETE", url, headers })).statusCode, 503);
  assert.equal((await app.inject({ method: "POST", url, headers, payload: { image: png } })).statusCode, 503);
  assert.deepEqual(await readdir(dir), [blocked]);
  const profileAfterError = await app.inject({ method: "GET", url: "/api/profile", headers });
  assert.equal(profileAfterError.json().user.avatarPath, blocked);
  await rm(join(dir, blocked), { recursive: true });
  assert.equal((await app.inject({ method: "DELETE", url, headers })).statusCode, 200);
}
