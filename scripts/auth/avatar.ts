import { randomBytes } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, readFile, unlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { AuthError } from "./errors.ts";

export type AvatarType = "image/png" | "image/jpeg";

export function avatarMaxBytes(env: NodeJS.ProcessEnv = process.env) {
  const parsed = Number(env.MAX_AVATAR_BYTES ?? 2 * 1024 * 1024);
  return Number.isFinite(parsed) && parsed > 0 ? Math.min(parsed, 10 * 1024 * 1024) : 2 * 1024 * 1024;
}

export function uploadDir(env: NodeJS.ProcessEnv = process.env) {
  return env.UPLOAD_DIR?.trim() || (existsSync("/data/uploads") ? "/data/uploads" : "uploads");
}

function parsePng(bytes: Buffer) {
  if (bytes.length < 33 || bytes.readUInt32BE(0) !== 0x89504e47 || bytes.readUInt32BE(4) !== 0x0d0a1a0a)
    return null;
  let offset = 8;
  let width = 0;
  let height = 0;
  let sawEnd = false;
  while (offset + 12 <= bytes.length) {
    const length = bytes.readUInt32BE(offset);
    const type = bytes.toString("ascii", offset + 4, offset + 8);
    const next = offset + 12 + length;
    if (next > bytes.length) return null;
    if (type === "IHDR") {
      if (length !== 13) return null;
      width = bytes.readUInt32BE(offset + 8);
      height = bytes.readUInt32BE(offset + 12);
      const depth = bytes[offset + 16]!;
      const color = bytes[offset + 17]!;
      if (![1, 2, 4, 8, 16].includes(depth) || ![0, 2, 3, 4, 6].includes(color)) return null;
    }
    if (type === "IEND") {
      sawEnd = true;
      break;
    }
    offset = next;
  }
  if (!sawEnd || width < 1 || height < 1 || width > 4096 || height > 4096) return null;
  return { type: "image/png" as const, width, height };
}

function parseJpeg(bytes: Buffer) {
  if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) return null;
  let offset = 2;
  let width = 0;
  let height = 0;
  let sawFrame = false;
  let sawScan = false;
  while (offset + 4 <= bytes.length) {
    if (bytes[offset] !== 0xff) return null;
    while (bytes[offset] === 0xff) offset++;
    const marker = bytes[offset++]!;
    if (marker === 0xd9) break;
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) continue;
    if (offset + 2 > bytes.length) return null;
    const length = bytes.readUInt16BE(offset);
    if (length < 2 || offset + length > bytes.length) return null;
    if ([0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf].includes(marker)) {
      if (length < 7) return null;
      height = bytes.readUInt16BE(offset + 3);
      width = bytes.readUInt16BE(offset + 5);
      sawFrame = true;
    }
    offset += length;
    if (marker === 0xda) {
      sawScan = true;
      break;
    }
  }
  if (!sawFrame || !sawScan || !bytes.includes(Buffer.from([0xff, 0xd9]), offset)) return null;
  if (width < 1 || height < 1 || width > 4096 || height > 4096) return null;
  return { type: "image/jpeg" as const, width, height };
}

export function validateAvatarBytes(bytes: Buffer, mime: AvatarType) {
  if (!bytes.length || bytes.length > avatarMaxBytes()) throw new AuthError(400, "Файл больше допустимого размера.");
  const parsed = mime === "image/png" ? parsePng(bytes) : parseJpeg(bytes);
  if (!parsed || parsed.type !== mime) throw new AuthError(400, "Файл не является корректным PNG или JPEG.");
  return parsed;
}

export function decodeAvatarDataUrl(image: unknown) {
  if (typeof image !== "string") throw new AuthError(400, "Выберите файл изображения.");
  const match = /^data:(image\/(?:png|jpeg));base64,([A-Za-z0-9+/=\s]+)$/.exec(image);
  if (!match) throw new AuthError(400, "Допустимы только PNG и JPEG.");
  const bytes = Buffer.from(match[2]!.replace(/\s+/g, ""), "base64");
  return { bytes, mime: match[1] as AvatarType };
}

export async function saveAvatarFile(bytes: Buffer, mime: AvatarType, dir = uploadDir()) {
  const name = randomBytes(16).toString("hex") + (mime === "image/png" ? ".png" : ".jpg");
  try {
    await mkdir(dir, { recursive: true });
    await writeFile(join(dir, name), bytes, { flag: "wx", mode: 0o600 });
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code === "ENOSPC" || code === "EDQUOT") throw new AuthError(503, "На сервере недостаточно места для фото.");
    if (code === "EACCES" || code === "EPERM" || code === "EROFS")
      throw new AuthError(503, "У сервиса нет права записи в папку для фото.");
    throw new AuthError(503, "Не удалось сохранить файл фото на сервере.");
  }
  return name;
}

export async function removeAvatarFile(name: string | null, dir = uploadDir()) {
  if (!name) return;
  if (!/^[a-f0-9]{32}\.(png|jpg)$/.test(name)) throw new AuthError(500, "Некорректное имя файла фото.");
  await unlink(join(dir, name)).catch((error: NodeJS.ErrnoException) => {
    if (error.code !== "ENOENT") throw new AuthError(503, "Не удалось удалить фото с диска. Повторите попытку.");
  });
}

export async function readAvatarFile(name: string, dir = uploadDir()) {
  if (!/^[a-f0-9]{32}\.(png|jpg)$/.test(name)) return null;
  const bytes = await readFile(join(dir, name)).catch(() => null);
  if (!bytes) return null;
  return { bytes, type: name.endsWith(".png") ? "image/png" : "image/jpeg" };
}
