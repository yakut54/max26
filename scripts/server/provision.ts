import { db } from "../db/catalog-data.ts";
import { ensureSchema } from "../db/migrate.ts";
import { workspaceToken } from "./workspace-token.ts";

try {
  await ensureSchema(db);
  const result = await db.query(
    `SELECT u.workspace FROM users u JOIN workspaces w ON w.key=u.workspace AND w.owner_id=u.id
     WHERE u.login=$1 AND u.confirmed_at IS NOT NULL AND u.max_link LIKE 'https://max.ru/u/%'`,
    [process.argv[2]]);
  const workspace = result.rows[0]?.workspace;
  if (!workspace || !/^u-[a-f0-9]{20}$/.test(workspace)) {
    console.error("Проверьте логин, подтверждение почты и ссылку MAX.");
    process.exitCode = 1;
  } else {
    process.stdout.write(workspace + " " + workspaceToken(workspace) + "\n");
  }
} finally {
  await db.end();
}
