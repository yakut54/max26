import type pg from "pg";
import { db } from "../db/catalog-data.ts";
import { ensureSchema } from "../db/migrate.ts";
import { AuthError } from "./errors.ts";
import { mapUser, type AuthUser } from "./users.ts";

export async function updateProfile(
  userId: string,
  input: { timezone?: string; maxLink?: string | null },
  pool: pg.Pool = db,
): Promise<AuthUser> {
  await ensureSchema(pool);
  const current = await pool.query("SELECT timezone,max_link FROM users WHERE id=$1", [userId]);
  if (!current.rows[0]) throw new AuthError(404, "Пользователь не найден.");
  const timezone = input.timezone ?? String(current.rows[0].timezone);
  const maxLink = input.maxLink === undefined ? current.rows[0].max_link : input.maxLink;
  if (!Intl.supportedValuesOf("timeZone").includes(timezone))
    throw new AuthError(400, "Выберите поддерживаемый часовой пояс.");
  if (maxLink !== null && !/^https:\/\/max\.ru\/[A-Za-z0-9_\-/]+$/.test(String(maxLink)))
    throw new AuthError(400, "Ссылка должна начинаться с https://max.ru/.");
  const result = await pool.query(
    `UPDATE users SET timezone=$2, max_link=$3, updated_at=now() WHERE id=$1
     RETURNING id,email,login,workspace,timezone,max_link,avatar_path,confirmed_at,created_at`,
    [userId, timezone, maxLink],
  );
  return mapUser(result.rows[0]!);
}

export async function setAvatarPath(userId: string, avatarPath: string | null, pool: pg.Pool = db) {
  await ensureSchema(pool);
  const result = await pool.query(
    `UPDATE users SET avatar_path=$2, updated_at=now() WHERE id=$1
     RETURNING id,email,login,workspace,timezone,max_link,avatar_path,confirmed_at,created_at`,
    [userId, avatarPath],
  );
  if (!result.rows[0]) throw new AuthError(404, "Пользователь не найден.");
  return mapUser(result.rows[0]);
}
