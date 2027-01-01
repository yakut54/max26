import { db } from "../db/catalog-data.ts";
import { createAuth } from "./service.ts";
import { randomToken } from "./token.ts";

const email = (process.argv[2] ?? "admin@max26.local").trim().toLowerCase();
const login = (process.argv[3] ?? "admin").trim().toLowerCase();
const password = process.argv[4] ?? randomToken(12);
const auth = createAuth();

try {
  const user = await auth.register({
    email,
    login,
    password,
    timezone: "Asia/Novosibirsk",
  });
  await db.query("UPDATE users SET confirmed_at=now() WHERE id=$1", [user.id]);
  console.log("Создан пользователь: " + login);
  console.log("Почта: " + email);
  console.log("Пароль: " + password);
} catch (error) {
  const existing = await db.query<{ id: string; confirmed_at: Date | null }>(
    "SELECT id, confirmed_at FROM users WHERE email=$1 OR login=$1",
    [email],
  );
  if (!existing.rows[0]) throw error;
  await db.query("UPDATE users SET confirmed_at=now() WHERE id=$1", [existing.rows[0].id]);
  console.log("Пользователь уже существует. Почта подтверждена: " + login);
  console.log("Пароль не изменён.");
} finally {
  await db.end();
}
