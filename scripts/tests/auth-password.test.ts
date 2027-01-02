import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readAvatarFile, removeAvatarFile, saveAvatarFile, validateAvatarBytes, decodeAvatarDataUrl } from "../auth/avatar.ts";
import { clearSessionCookie, localSessionCookieName, parseCookies, secureSessionCookieName, sessionCookie, sessionTokenFromHeaders } from "../auth/cookies.ts";
import { hashPassword, validatePassword, verifyPassword } from "../auth/password.ts";

function png() {
  const signature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(1, 0);
  ihdr.writeUInt32BE(1, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  const chunk = (type: string, data: Buffer) => {
    const head = Buffer.alloc(8);
    head.writeUInt32BE(data.length, 0);
    head.write(type, 4, "ascii");
    return Buffer.concat([head, data, Buffer.alloc(4)]);
  };
  return Buffer.concat([signature, chunk("IHDR", ihdr), chunk("IEND", Buffer.alloc(0))]);
}

test("passwords use argon2id, reject common passwords and verify safely", async () => {
  const hash = await hashPassword("correct horse battery");
  assert.match(hash, /^argon2id\$19\$19456\$2\$1\$/);
  assert.equal(await verifyPassword("correct horse battery", hash), true);
  assert.equal(await verifyPassword("wrong password here", hash), false);
  assert.notEqual(await hashPassword("correct horse battery"), hash);
  assert.match(validatePassword("short") ?? "", /8/);
  assert.match(validatePassword("a".repeat(129)) ?? "", /128/);
  assert.match(validatePassword("password123") ?? "", /часто/);
  assert.equal(validatePassword("длинный надёжный пароль"), null);
});

test("session cookies keep strict attributes and parse back", () => {
  const env = { COOKIE_SECURE: "true" } as NodeJS.ProcessEnv;
  const header = sessionCookie("abc", env);
  assert.match(header, new RegExp("^" + secureSessionCookieName + "=abc;"));
  assert.match(header, /HttpOnly/);
  assert.match(header, /SameSite=Lax/);
  assert.match(header, /Path=\//);
  assert.match(header, /Secure/);
  assert.deepEqual(parseCookies(secureSessionCookieName + "=a%2Bb; other=1"), {
    [secureSessionCookieName]: "a+b", other: "1",
  });
  assert.match(clearSessionCookie(env), /Max-Age=0/);

  const localEnv = { COOKIE_SECURE: "false" } as NodeJS.ProcessEnv;
  const localHeader = sessionCookie("abc", localEnv);
  assert.match(localHeader, new RegExp("^" + localSessionCookieName + "=abc;"));
  assert.doesNotMatch(localHeader, /Secure/);
  const noRemember = sessionCookie("abc", localEnv, false);
  assert.doesNotMatch(noRemember, /Max-Age=/);
  assert.equal(sessionTokenFromHeaders({ cookie: localSessionCookieName + "=tok" }), "tok");
});

test("avatar validation accepts only real PNG and JPEG images", async () => {
  const bytes = png();
  const parsed = validateAvatarBytes(bytes, "image/png");
  assert.deepEqual(parsed, { type: "image/png", width: 1, height: 1 });
  assert.throws(() => validateAvatarBytes(Buffer.from("<svg></svg>"), "image/png"));
  assert.throws(() => decodeAvatarDataUrl("data:image/svg+xml;base64,PHN2Zz4="));
  const decoded = decodeAvatarDataUrl("data:image/png;base64," + bytes.toString("base64"));
  assert.equal(decoded.mime, "image/png");
  assert.deepEqual(decoded.bytes, bytes);
  const dir = await mkdtemp(join(tmpdir(), "max26-avatar-unit-"));
  try {
    const name = await saveAvatarFile(bytes, "image/png", dir);
    const loaded = await readAvatarFile(name, dir);
    assert.equal(loaded?.type, "image/png");
    assert.deepEqual(loaded?.bytes, bytes);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("the default upload directory is writable by the application user", async () => {
  const name = await saveAvatarFile(png(), "image/png");
  try {
    assert.deepEqual((await readAvatarFile(name))?.bytes, png());
  } finally {
    await removeAvatarFile(name);
  }
  assert.equal(await readAvatarFile(name), null);
});
