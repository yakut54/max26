import { randomUUID } from "node:crypto";
import type pg from "pg";
import { db } from "../db/catalog-data.ts";
import { ensureSchema } from "../db/migrate.ts";
import { AuthError } from "./errors.ts";

export type AuthUser = {
  id: string;
  email: string;
  login: string;
  workspace: string;
  timezone: string;
  maxLink: string | null;
  avatarPath: string | null;
  confirmed: boolean;
  createdAt: string;
};

export type UserWithHash = AuthUser & { passwordHash: string };

export function mapUser(row: Record<string, unknown>): AuthUser {
  return {
    id: String(row.id),
    email: String(row.email),
    login: String(row.login),
    workspace: String(row.workspace),
    timezone: String(row.timezone),
    maxLink: row.max_link == null ? null : String(row.max_link),
    avatarPath: row.avatar_path == null ? null : String(row.avatar_path),
    confirmed: row.confirmed_at != null,
    createdAt: new Date(String(row.created_at)).toISOString(),
  };
}

const columns = "id,email,login,workspace,timezone,max_link,avatar_path,confirmed_at,created_at";

export async function createUser(input: {
  email: string;
  login: string;
  passwordHash: string;
  timezone: string;
}, pool: pg.Pool = db): Promise<AuthUser> {
  await ensureSchema(pool);
  const workspace = "u-" + randomUUID().replaceAll("-", "").slice(0, 20);
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const inserted = await client.query(
      `INSERT INTO users(email,login,password_hash,timezone,workspace)
       VALUES ($1,$2,$3,$4,$5) RETURNING ${columns}`,
      [input.email, input.login, input.passwordHash, input.timezone, workspace],
    );
    await client.query("INSERT INTO workspaces(key,owner_id) VALUES ($1,$2)", [workspace, inserted.rows[0].id]);
    await client.query("COMMIT");
    return mapUser(inserted.rows[0]);
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    if ((error as { code?: string }).code === "23505")
      throw new AuthError(409, "Почта или логин уже заняты.");
    throw error;
  } finally {
    client.release();
  }
}

export async function findUserForLogin(identity: string, pool: pg.Pool = db): Promise<UserWithHash | undefined> {
  await ensureSchema(pool);
  const result = await pool.query(
    `SELECT ${columns},password_hash FROM users WHERE email=$1 OR login=$1`,
    [identity],
  );
  const row = result.rows[0];
  if (!row) return undefined;
  return { ...mapUser(row), passwordHash: String(row.password_hash) };
}

export async function findUserById(id: string, pool: pg.Pool = db): Promise<AuthUser | undefined> {
  const result = await pool.query(`SELECT ${columns} FROM users WHERE id=$1`, [id]);
  return result.rows[0] ? mapUser(result.rows[0]) : undefined;
}
