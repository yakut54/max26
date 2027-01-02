import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import pg from "pg";
import { chromium, type Page } from "playwright";
import { createAuth } from "../auth/service.ts";
import { validateAvatarBytes } from "../auth/avatar.ts";
import { buildApp } from "../server/app.ts";

async function selectPhoto(page: Page, format: "png" | "jpeg") {
  const mimeType = "image/" + format;
  const data = await page.evaluate(type => {
    const canvas = document.createElement("canvas");
    canvas.width = 800;
    canvas.height = 600;
    const ctx = canvas.getContext("2d")!;
    ctx.fillStyle = "#192345";
    ctx.fillRect(0, 0, 800, 600);
    ctx.fillStyle = "#ff0000";
    ctx.fillRect(0, 0, 80, 600);
    return canvas.toDataURL(type).split(",")[1];
  }, mimeType);
  await page.getByLabel("Новое фото").setInputFiles({
    name: "portrait." + format, mimeType, buffer: Buffer.from(data, "base64"),
  });
  const preview = page.getByRole("img", { name: "Предпросмотр фото" });
  await preview.waitFor();
  const size = await preview.evaluate(async (img: HTMLImageElement) => {
    await img.decode();
    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d")!;
    ctx.drawImage(img, 0, 0);
    return [img.naturalWidth, img.naturalHeight, ctx.getImageData(0, 0, 1, 1).data[0]];
  });
  assert.deepEqual(size.slice(0, 2), [512, 512]);
  assert.ok(size[2] < 50);
  await page.getByRole("button", { name: "Сохранить фото" }).click();
  await page.getByText("Фото профиля обновлено.", { exact: true }).waitFor();
  assert.equal(await page.locator("input[type=file]").inputValue(), "");
}

async function checkLayout(page: Page) {
  for (const width of [1440, 1024, 800, 760, 390, 320]) {
    await page.setViewportSize({ width, height: 920 });
    const profile = await page.locator("form").boundingBox();
    const photo = await page.locator("section").filter({ hasText: "Фото профиля" }).boundingBox();
    const avatar = await page.locator("header span:has(> [role=img])").boundingBox();
    assert.ok(profile && photo && avatar);
    assert.deepEqual([avatar.width, avatar.height], [50, 50]);
    const status = await page.locator("header span:has(> [role=status])").boundingBox();
    assert.ok(status && status.x >= avatar.x + avatar.width, "status overlaps avatar at " + width);
    if (width > 760) {
      assert.ok(photo.x >= profile.x + profile.width);
      assert.equal(photo.y, profile.y);
    } else {
      assert.ok(photo.y >= profile.y + profile.height);
    }
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "width " + width);
  }
}

test("profile photo is cropped, saved, displayed, replaced and deleted from disk", {
  skip: !process.env.MAX26_BROWSER_TEST || !process.env.DATABASE_URL,
}, async t => {
  const schema = "avatar_flow_" + process.pid;
  const connectionString = process.env.DATABASE_URL;
  const admin = new pg.Pool({ connectionString });
  const pool = new pg.Pool({ connectionString, options: "-c search_path=" + schema });
  const dir = await mkdtemp(join(tmpdir(), "max26-avatar-test-"));
  const previousUrl = process.env.APP_URL;
  const previousCookie = process.env.COOKIE_SECURE;
  t.after(async () => {
    if (previousUrl === undefined) delete process.env.APP_URL;
    else process.env.APP_URL = previousUrl;
    if (previousCookie === undefined) delete process.env.COOKIE_SECURE;
    else process.env.COOKIE_SECURE = previousCookie;
    await pool.end();
    await admin.query("DROP SCHEMA IF EXISTS " + schema + " CASCADE");
    await admin.end();
    await rm(dir, { recursive: true, force: true });
  });
  await admin.query("CREATE SCHEMA " + schema);
  let confirmation = "";
  const auth = createAuth({ pool, dir, enqueue: async mail => { confirmation = mail.token; } });
  const password = "длинный надёжный пароль";
  const user = await auth.register({ login: "owner", email: "owner@example.test", password, timezone: "Asia/Novosibirsk" });
  await auth.confirm(confirmation);
  const { app } = buildApp({ auth, startFeed: false, logger: false, browserFor: () => { throw Error("Unexpected MAX access"); } });
  const base = await app.listen({ host: "127.0.0.1", port: 0 });
  process.env.APP_URL = base;
  process.env.COOKIE_SECURE = "false";
  const browser = await chromium.launch(process.env.MAX26_BROWSER_TEST === "chrome" ? { channel: "chrome" } : {});
  try {
    const page = await browser.newPage();
    page.setDefaultTimeout(6000);
    const login = await page.request.post(base + "/api/auth/login", {
      headers: { origin: base, "x-max26-control": "1" }, data: { identity: user.login, password },
    });
    assert.equal(login.status(), 200);
    await page.goto(base + "/#profile");
    await page.getByLabel("Новое фото").waitFor();
    await checkLayout(page);
    await page.setViewportSize({ width: 1440, height: 900 });
    const header = page.locator("header img");
    const photo = page.getByRole("img", { name: "Фото профиля" });
    await selectPhoto(page, "jpeg");
    const [first] = await readdir(dir);
    const bytes = await readFile(join(dir, first));
    assert.equal(validateAvatarBytes(bytes, "image/png").width, 512);
    await page.reload();
    await photo.waitFor();
    await header.evaluate((img: HTMLImageElement) => img.decode());
    assert.ok((await header.getAttribute("src"))?.endsWith(first));
    assert.equal(await photo.getAttribute("src"), await header.getAttribute("src"));
    await selectPhoto(page, "png");
    const files = await readdir(dir);
    assert.equal(files.length, 1);
    assert.notEqual(files[0], first);
    await page.getByRole("button", { name: "Удалить фото" }).click();
    await page.getByRole("button", { name: "Отмена" }).click();
    assert.deepEqual(await readdir(dir), files);
    await page.getByRole("button", { name: "Удалить фото" }).click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Удалить фото" }).click();
    await page.getByText("Фото удалено.", { exact: true }).waitFor();
    assert.deepEqual(await readdir(dir), []);
    assert.equal((await page.request.get(base + "/api/profile/avatar")).status(), 404);
    await page.reload();
    await page.locator("header [role=img]").waitFor();
    assert.equal(await header.count(), 0);
    assert.equal(await photo.textContent(), "O");
    assert.equal((await pool.query("SELECT avatar_path FROM users WHERE id=$1", [user.id])).rows[0].avatar_path, null);
  } finally {
    await browser.close();
    await app.close();
  }
});
