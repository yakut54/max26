import type pg from "pg";
import { ensureSchema } from "../db/migrate.ts";
import { type AvatarType, removeAvatarFile, saveAvatarFile } from "./avatar.ts";
import { AuthError } from "./errors.ts";
import { mapUser } from "./users.ts";

type Image = { bytes: Buffer; mime: AvatarType };

export async function replaceAvatar(pool: pg.Pool, dir: string, userId: string, image: Image | null,
  expected?: string) {
  await ensureSchema(pool);
  const client = await pool.connect();
  let created: string | null = null;
  let committing = false;
  try {
    await client.query("BEGIN");
    const current = await client.query("SELECT avatar_path FROM users WHERE id=$1 FOR UPDATE", [userId]);
    if (!current.rowCount) throw new AuthError(404, "Пользователь не найден.");
    const old = current.rows[0].avatar_path as string | null;
    if (old && expected && old !== expected) throw new AuthError(409, "Фото изменилось. Обновите страницу.");
    if (image) created = await saveAvatarFile(image.bytes, image.mime, dir);
    const result = await client.query(
      `UPDATE users SET avatar_path=$2, updated_at=now() WHERE id=$1
       RETURNING id,email,login,workspace,timezone,max_link,avatar_path,confirmed_at,created_at`,
      [userId, created]);
    await removeAvatarFile(old, dir);
    committing = true;
    await client.query("COMMIT");
    return mapUser(result.rows[0]);
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    if (!committing && created) await removeAvatarFile(created, dir);
    throw error;
  } finally {
    client.release();
  }
}
