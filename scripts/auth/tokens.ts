import type pg from "pg";
import { db } from "../db/catalog-data.ts";
import { ensureSchema } from "../db/migrate.ts";
import { revokeAllSessions } from "./sessions.ts";
import { hashToken, randomToken } from "./token.ts";

export type EmailTokenKind = "confirm" | "reset";
export const emailTokenTtl = { confirm: 24 * 60 * 60, reset: 30 * 60 } as const;

export async function issueEmailToken(
  userId: string,
  kind: EmailTokenKind,
  pool: pg.Pool = db,
) {
  await ensureSchema(pool);
  await pool.query(
    "UPDATE email_tokens SET used_at=now() WHERE user_id=$1 AND kind=$2 AND used_at IS NULL",
    [userId, kind],
  );
  const token = randomToken();
  await pool.query(
    `INSERT INTO email_tokens(user_id,kind,token_hash,expires_at)
     VALUES ($1,$2,$3, now() + ($4 * interval '1 second'))`,
    [userId, kind, hashToken(token), emailTokenTtl[kind]],
  );
  return token;
}

async function consume(
  client: pg.PoolClient,
  token: string,
  kind: EmailTokenKind,
) {
  const result = await client.query<{ user_id: string }>(
    `UPDATE email_tokens SET used_at=now()
     WHERE token_hash=$1 AND kind=$2 AND used_at IS NULL AND expires_at > now()
     RETURNING user_id`,
    [hashToken(token), kind],
  );
  return result.rows[0]?.user_id ?? null;
}

export async function confirmEmailWithToken(token: string, pool: pg.Pool = db) {
  await ensureSchema(pool);
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const userId = await consume(client, token, "confirm");
    if (!userId) {
      await client.query("ROLLBACK");
      return null;
    }
    await client.query("UPDATE users SET confirmed_at=COALESCE(confirmed_at, now()), updated_at=now() WHERE id=$1", [userId]);
    await client.query("COMMIT");
    return userId;
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}

export async function resetPasswordWithToken(token: string, passwordHash: string, pool: pg.Pool = db) {
  await ensureSchema(pool);
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const userId = await consume(client, token, "reset");
    if (!userId) {
      await client.query("ROLLBACK");
      return null;
    }
    await client.query("UPDATE users SET password_hash=$2, updated_at=now() WHERE id=$1", [userId, passwordHash]);
    await revokeAllSessions(userId, client);
    await client.query("COMMIT");
    return userId;
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}
