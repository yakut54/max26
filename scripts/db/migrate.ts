import { createHash } from "node:crypto";
import { readFile, readdir } from "node:fs/promises";
import pg from "pg";

const directory = new URL("./migrations/", import.meta.url);
const initialized = new WeakMap<pg.Pool, Promise<void>>();

export async function migrateSchema(client: pg.PoolClient) {
  const files = (await readdir(directory)).filter(name => name.endsWith(".sql")).sort();
  const versions = new Set<string>();
  const migrations = await Promise.all(files.map(async name => {
    const version = /^(\d{3})-[\w-]+\.sql$/.exec(name)?.[1];
    if (!version || versions.has(version)) throw Error("Проверьте номер миграции " + name);
    versions.add(version);
    const sql = await readFile(new URL(name, directory), "utf8");
    const checksum = createHash("sha256").update(sql.replace(/\r\n/g,"\n")).digest("hex");
    return { version, name, sql, checksum };
  }));
  await client.query("SELECT pg_advisory_xact_lock(hashtext('max26-schema'))");
  await client.query(`CREATE TABLE IF NOT EXISTS max26_schema_history (
    version text PRIMARY KEY, name text NOT NULL, checksum text NOT NULL,
    applied_at timestamptz NOT NULL DEFAULT now()
  )`);
  const history = await client.query<{version:string;name:string;checksum:string}>(
    "SELECT version,name,checksum FROM max26_schema_history ORDER BY version",
  );
  for (const [index, row] of history.rows.entries()) {
    const migration = migrations[index];
    if (!migration || row.version !== migration.version || row.name !== migration.name ||
        row.checksum !== migration.checksum)
      throw Error("Проверьте ранее применённую миграцию " + row.name);
  }
  for (const migration of migrations.slice(history.rowCount ?? 0)) {
    await client.query(migration.sql);
    await client.query("INSERT INTO max26_schema_history(version,name,checksum) VALUES ($1,$2,$3)",
      [migration.version,migration.name,migration.checksum]);
  }
}

async function upgrade(pool:pg.Pool) {
  const client=await pool.connect();
  try {
    await client.query("BEGIN");
    await migrateSchema(client);
    await client.query("COMMIT");
  } catch(error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

export function ensureSchema(pool:pg.Pool) {
  const previous=initialized.get(pool);
  if(previous) return previous;
  const work=upgrade(pool).catch(error => {
    initialized.delete(pool);
    throw error;
  });
  initialized.set(pool,work);
  return work;
}

if (import.meta.main) {
  if (!process.argv.includes("--apply")) throw Error("Use --apply to apply migrations");
  if (!process.env.DATABASE_URL) throw Error("DATABASE_URL is required");
  const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
  try {
    await ensureSchema(pool);
    console.log("Migrations applied.");
  } finally {
    await pool.end();
  }
}
