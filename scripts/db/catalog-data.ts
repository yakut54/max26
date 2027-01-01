import pg from "pg";
import { ensureSchema } from "./migrate.ts";
import { currentWorkspace, LEGACY_WORKSPACE } from "./workspace.ts";
import type {
  Catalog,
  Mailing,
  Destination,
} from "../admin/admin-model.ts";
import { initialAutopost } from "../autopost/autopost-defaults.ts";
import type { State } from "../scheduler/scheduler.ts";

export const db = new pg.Pool({
  connectionString: process.env.DATABASE_URL,
  max: 3,
  connectionTimeoutMillis: 5000,
});

type Post = {
  text: string;
  html: string;
  image: Buffer;
  mime: string;
  version: string;
  bold: number;
};

export async function material(
  version: string,
  client: pg.Pool | pg.PoolClient = db,
  workspace = currentWorkspace(),
): Promise<Post> {
  const result = await client.query(
    "SELECT caption AS text,html,image,mime,version,bold FROM max26_material WHERE workspace=$1 AND version=$2 AND image IS NOT NULL",
    [workspace, version],
  );
  if (!result.rows.length) throw Error("Материал не найден");
  return result.rows[0];
}

export async function storePost(
  post: Post,
  client: pg.Pool | pg.PoolClient = db,
  workspace = currentWorkspace(),
) {
  await client.query(
    "INSERT INTO max26_material(workspace,version,caption,html,mime,bold,image) VALUES($1,$2,$3,$4,$5,$6,$7) ON CONFLICT (workspace,version) DO UPDATE SET image=EXCLUDED.image WHERE max26_material.image IS NULL",
    [
      workspace,
      post.version,
      post.text,
      post.html,
      post.mime,
      post.bold,
      post.image,
    ],
  );
}

export async function seed(
  state: State,
  input: { message: Post; second: Post; rules: { account: string } },
  workspace = currentWorkspace(),
) {
  await ensureSchema(db);
  if (await catalog(db, workspace)) return;
  const chats: Destination[] = state.chats.map(({ id, name }) => ({
    id,
    name,
    url: "https://web.max.ru" + id,
    disabled: false,
    archived: false,
    approved: true,
    check: {
      status: "existing",
      at: 0,
      description: "",
      pins: [],
      incomplete: true,
      reason: "Действующий чат · требуется проверка правил",
    },
  }));
  const campaigns: Mailing[] = [];
  for (const [id, post] of [
    [1, input.message],
    [2, input.second],
  ] as const) {
    await storePost({ ...post, image: Buffer.from(post.image) }, db, workspace);
    campaigns.push({
      id,
      name: id === 1 ? "Объявления" : "Реклама и тарифы",
      version: post.version,
      text: post.text,
      min: id === 1 ? 1 : 120,
      max: id === 1 ? 3 : 120,
      targets: chats.map((c) => c.id),
      muted: [],
      status: "active",
    });
  }
  await db.query(
    "INSERT INTO max26_catalog(workspace,settings) VALUES($1,$2) ON CONFLICT DO NOTHING",
    [workspace, { account: input.rules.account, chats, campaigns }],
  );
}
export async function catalog(
  client: pg.Pool | pg.PoolClient = db,
  workspace = currentWorkspace(),
): Promise<Catalog | undefined> {
  const result = await client.query(
    "SELECT settings,revision FROM max26_catalog WHERE workspace=$1",
    [workspace],
  );
  const row = result.rows[0];
  if (!row) return;
  const config: Catalog = { ...row.settings, revision: row.revision };
  if (workspace === LEGACY_WORKSPACE && config.account === "Y")
    config.autopost ??= initialAutopost();
  return config;
}
export async function saveCatalog(
  { revision, ...settings }: Catalog,
  client: pg.Pool | pg.PoolClient = db,
  workspace = currentWorkspace(),
) {
  const result = await client.query(
    "UPDATE max26_catalog SET settings=$1,revision=revision+1 WHERE workspace=$2 AND revision=$3",
    [settings, workspace, revision],
  );
  if (!result.rowCount)
    throw Error("Данные изменились. Откройте форму заново.");
}
