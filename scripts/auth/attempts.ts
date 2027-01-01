import type pg from "pg";
import { db } from "../db/catalog-data.ts";
import { ensureSchema } from "../db/migrate.ts";

const windowMs = 15 * 60 * 1000;
const blockMs = 15 * 60 * 1000;
const limit = 5;

export function loginAttemptKeys(identity: string, ip: string) {
  return ["login:account:" + identity, "login:ip:" + ip];
}

export async function blockedUntil(keys: string[], pool: pg.Pool = db, now = Date.now()) {
  await ensureSchema(pool);
  const result = await pool.query<{ blocked_until: Date }>(
    "SELECT blocked_until FROM auth_attempts WHERE key = ANY($1::text[]) AND blocked_until > now()",
    [keys],
  );
  const times = result.rows.map((row) => new Date(row.blocked_until).getTime()).filter((time) => time > now);
  return times.length ? Math.max(...times) : null;
}

export async function recordFailure(key: string, pool: pg.Pool = db, now = Date.now()) {
  await ensureSchema(pool);
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query(
      "INSERT INTO auth_attempts(key) VALUES ($1) ON CONFLICT (key) DO NOTHING",
      [key],
    );
    const result = await client.query<{ attempts: number; window_start: Date; blocked_until: Date | null }>(
      "SELECT attempts, window_start, blocked_until FROM auth_attempts WHERE key=$1 FOR UPDATE",
      [key],
    );
    const row = result.rows[0]!;
    const windowStart = new Date(row.window_start).getTime();
    const blocked = row.blocked_until ? new Date(row.blocked_until).getTime() : 0;
    let attempts = row.attempts;
    let nextWindow = windowStart;
    if (blocked && blocked <= now) {
      attempts = 0;
      nextWindow = now;
    } else if (now - windowStart > windowMs) {
      attempts = 0;
      nextWindow = now;
    }
    attempts += 1;
    const until = attempts >= limit ? new Date(now + blockMs) : null;
    await client.query(
      "UPDATE auth_attempts SET attempts=$2, window_start=$3, blocked_until=$4 WHERE key=$1",
      [key, attempts, new Date(nextWindow), until],
    );
    await client.query("COMMIT");
    return until;
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}

export async function clearAttempts(keys: string[], pool: pg.Pool = db) {
  await pool.query("DELETE FROM auth_attempts WHERE key = ANY($1::text[])", [keys]);
}
