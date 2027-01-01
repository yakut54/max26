import type pg from "pg";
import { db } from "../db/catalog-data.ts";
import { ensureSchema } from "../db/migrate.ts";
import { mapUser, type AuthUser } from "./users.ts";

export type SessionRecord = {
  id: string;
  userId: string;
  csrfSecret: string;
  expiresAt: string;
  user: AuthUser;
};

export async function createSession(input: {
  userId: string;
  tokenHash: string;
  csrfSecret: string;
  expiresAt: Date;
  ip?: string;
  userAgent?: string;
}, pool: pg.Pool = db) {
  await ensureSchema(pool);
  const result = await pool.query<{ id: string }>(
    `INSERT INTO sessions(user_id,token_hash,csrf_secret,expires_at,ip,user_agent)
     VALUES ($1,$2,$3,$4,$5,$6) RETURNING id`,
    [input.userId, input.tokenHash, input.csrfSecret, input.expiresAt,
      input.ip?.slice(0, 100) ?? null, input.userAgent?.slice(0, 300) ?? null],
  );
  return result.rows[0]!.id;
}

export async function findSession(tokenHash: string, pool: pg.Pool = db): Promise<SessionRecord | undefined> {
  await ensureSchema(pool);
  const result = await pool.query(
    `SELECT s.id AS session_id, s.csrf_secret, s.expires_at,
            u.id, u.email, u.login, u.workspace, u.timezone, u.max_link,
            u.avatar_path, u.confirmed_at, u.created_at
     FROM sessions s JOIN users u ON u.id = s.user_id
     WHERE s.token_hash=$1 AND s.revoked_at IS NULL AND s.expires_at > now()`,
    [tokenHash],
  );
  const row = result.rows[0];
  if (!row) return undefined;
  return {
    id: String(row.session_id),
    userId: String(row.id),
    csrfSecret: String(row.csrf_secret),
    expiresAt: new Date(String(row.expires_at)).toISOString(),
    user: mapUser(row),
  };
}

export async function revokeSession(tokenHash: string, pool: pg.Pool = db) {
  await pool.query("UPDATE sessions SET revoked_at=now() WHERE token_hash=$1 AND revoked_at IS NULL", [tokenHash]);
}

export async function revokeAllSessions(userId: string, client: pg.Pool | pg.PoolClient = db) {
  await client.query("UPDATE sessions SET revoked_at=now() WHERE user_id=$1 AND revoked_at IS NULL", [userId]);
}
