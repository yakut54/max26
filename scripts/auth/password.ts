import { argon2, randomBytes, timingSafeEqual } from "node:crypto";
import { isCommonPassword } from "./common-passwords.ts";

// OWASP baseline for Argon2id: 19 MiB memory, 2 passes, 1 lane.
export const argon2Defaults = { memory: 19456, passes: 2, parallelism: 1, tagLength: 32 } as const;
const version = 19;

function derive(input: {
  message: Buffer;
  nonce: Buffer;
  memory: number;
  passes: number;
  parallelism: number;
  tagLength: number;
}): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    argon2("argon2id", input, (error, key) => {
      if (error) reject(error);
      else resolve(key);
    });
  });
}

function encode(salt: Buffer, hash: Buffer, params: typeof argon2Defaults) {
  return [
    "argon2id",
    version,
    params.memory,
    params.passes,
    params.parallelism,
    salt.toString("base64url"),
    hash.toString("base64url"),
  ].join("$");
}

function decode(stored: string) {
  const parts = stored.split("$");
  if (parts.length !== 7 || parts[0] !== "argon2id" || Number(parts[1]) !== version) return null;
  const [memory, passes, parallelism] = parts.slice(2, 5).map(Number);
  if (![memory, passes, parallelism].every((value) => Number.isInteger(value) && value > 0)) return null;
  if (memory! > 1_048_576 || passes! > 20 || parallelism! > 16) return null;
  try {
    const salt = Buffer.from(parts[5]!, "base64url");
    const hash = Buffer.from(parts[6]!, "base64url");
    if (salt.length < 8 || hash.length < 16) return null;
    return { memory: memory!, passes: passes!, parallelism: parallelism!, salt, hash };
  } catch {
    return null;
  }
}

export async function hashPassword(password: string) {
  const salt = randomBytes(16);
  const hash = await derive({ ...argon2Defaults, message: Buffer.from(password, "utf8"), nonce: salt });
  return encode(salt, hash, argon2Defaults);
}

export async function verifyPassword(password: string, stored: string) {
  const parsed = decode(stored);
  if (!parsed) return false;
  const hash = await derive({
    memory: parsed.memory,
    passes: parsed.passes,
    parallelism: parsed.parallelism,
    tagLength: parsed.hash.length,
    message: Buffer.from(password, "utf8"),
    nonce: parsed.salt,
  });
  return hash.length === parsed.hash.length && timingSafeEqual(hash, parsed.hash);
}

export function validatePassword(password: string, checkCommon = isCommonPassword): string | null {
  const length = [...password].length;
  if (length < 8) return "Пароль должен содержать минимум 8 символов.";
  if (length > 128) return "Пароль должен содержать максимум 128 символов.";
  if (checkCommon(password)) return "Этот пароль часто используют. Выберите другой пароль.";
  return null;
}
