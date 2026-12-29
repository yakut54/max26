import pg from "pg";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import type {
  Catalog,
  Mailing,
  Destination,
  Schedule,
} from "../admin/admin-model.ts";
import { initialAutopost } from "../autopost/autopost-defaults.ts";
import { destinations } from "../admin/admin-model.ts";
import type { State } from "../scheduler/scheduler.ts";
import { forever } from "../scheduler/recovery.ts";

export const workspace = process.env.MAX26_WORKSPACE ?? "max26-Y";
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
): Promise<Post> {
  const result = await client.query(
    "SELECT caption AS text,html,image,mime,version,bold FROM max26_material WHERE workspace=$1 AND version=$2 AND image IS NOT NULL",
    [workspace, version],
  );
  if (!result.rows.length) throw Error("Материал не найден");
  return result.rows[0];
}

async function storePost(post: Post, client: pg.Pool | pg.PoolClient = db) {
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
) {
  await db.query(
    await readFile(
      new URL("./migrations/001-catalog.sql", import.meta.url),
      "utf8",
    ),
  );
  if (await catalog()) return;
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
    await storePost({ ...post, image: Buffer.from(post.image) });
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
): Promise<Catalog | undefined> {
  const result = await client.query(
    "SELECT settings,revision FROM max26_catalog WHERE workspace=$1",
    [workspace],
  );
  const row = result.rows[0];
  if (!row) return;
  const config: Catalog = { ...row.settings, revision: row.revision };
  if (workspace === "max26-Y" && config.account === "Y")
    config.autopost ??= initialAutopost();
  return config;
}
export async function saveCatalog(
  { revision, ...settings }: Catalog,
  client: pg.Pool | pg.PoolClient = db,
) {
  const result = await client.query(
    "UPDATE max26_catalog SET settings=$1,revision=revision+1 WHERE workspace=$2 AND revision=$3",
    [settings, workspace, revision],
  );
  if (!result.rowCount)
    throw Error("Данные изменились. Откройте форму заново.");
}
export function validateCampaign(c: Mailing, config: Catalog) {
  if (
    !c.name?.trim() ||
    c.name.length > 100 ||
    !c.text?.trim() ||
    c.text.length > 4000
  )
    throw Error("Проверьте название и текст");
  if (
    !Number.isInteger(c.min) ||
    !Number.isInteger(c.max) ||
    c.min < 1 ||
    c.min > c.max ||
    c.max > 10080
  )
    throw Error(
      "Интервал от 1 до 10080 минут. Минимум должен быть меньше или равен максимуму.",
    );
  validateSchedule(c);
  if (
    !Array.isArray(c.targets) ||
    !Array.isArray(c.muted) ||
    new Set(c.targets).size !== c.targets.length ||
    c.targets.some((id) => !config.chats.some((chat) => chat.id === id)) ||
    c.muted.some((id) => !c.targets.includes(id))
  )
    throw Error("Проверьте список площадок");
  if (c.status === "active" && !destinations(config, c).length)
    throw Error("Выберите хотя бы один доступный чат");
}
export function validateSchedule(c: Schedule) {
  if (c.start !== undefined || c.end !== undefined) {
    // Both bounds come together: minutes from the Novosibirsk midnight. An earlier end means a time that
    // crosses midnight, and equal bounds cover the whole day.
    const start = c.start ?? NaN,
      end = c.end ?? NaN;
    if (
      !Number.isInteger(start) ||
      !Number.isInteger(end) ||
      start < 0 ||
      start >= 1440 ||
      end < 0 ||
      end >= 1440
    )
      throw Error("Время отправок — от 00:00 до 23:59 по Новосибирску.");
  }
  // A missing bound of the lifetime is open.
  const moment = (value: number | undefined) =>
    value === undefined ||
    (Number.isInteger(value) && value >= 0 && value <= forever);
  if (
    !moment(c.startsAt) ||
    !moment(c.endsAt) ||
    (c.startsAt !== undefined &&
      c.endsAt !== undefined &&
      c.startsAt >= c.endsAt)
  )
    throw Error("Окончание действия должно быть позже начала.");
}
function escapeHtml(text: string) {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}
export type CaptionPart = { text: string; bold?: boolean; href?: string };
// Builds the publication HTML from caption parts the same way the seeded materials do: bold parts
// become <b>, link parts become <a>, newlines become <br>. The parts must join into the stored
// plain text, so the send pipeline can verify both against the editor draft.
export function partsHtml(parts: CaptionPart[]) {
  const html = parts
    .map((part) => {
      if (part.href && !/^https?:\/\//i.test(part.href))
        throw Error(
          "Ссылка в разметке должна начинаться с http:// или https://",
        );
      const value = part.text
        .replaceAll("&", "&amp;")
        .replaceAll("<", "&lt;")
        .replaceAll(">", "&gt;")
        .replaceAll("\n", "<br>");
      return part.bold
        ? `<b>${value}</b>`
        : part.href
          ? `<a href="${escapeHtml(part.href)}">${value}</a>`
          : value;
    })
    .join("");
  return { html, bold: parts.filter((part) => part.bold).length };
}
async function editPost(
  client: pg.PoolClient,
  text: string,
  old: Mailing | undefined,
  image?: string,
  caption?: CaptionPart[],
) {
  const previous = old?.version
    ? await material(old.version, client)
    : old?.captionVersion
      ? (
          await client.query(
            "SELECT caption AS text,html,bold FROM max26_material WHERE workspace=$1 AND version=$2",
            [workspace, old.captionVersion],
          )
        ).rows[0]
      : undefined;
  if (!image && previous?.text === text) return previous.version;
  const match = image?.match(
    /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/,
  );
  if (image && !match) throw Error("Выберите JPEG, PNG или WebP");
  const bytes = match ? Buffer.from(match[2], "base64") : previous?.image;
  const mime = match?.[1] ?? previous?.mime;
  if (!bytes || !mime || bytes.length > 5 * 1024 * 1024 || bytes.length < 16)
    throw Error("Нужен баннер до 5 МБ");
  const valid =
    mime === "image/jpeg"
      ? bytes.readUInt16BE() === 0xffd8
      : mime === "image/png"
        ? bytes.readUInt32BE() === 0x89504e47
        : bytes.toString("ascii", 8, 12) === "WEBP";
  if (!valid) throw Error("Формат баннера не совпадает с содержимым");
  if (caption && caption.map((part) => part.text).join("") !== text)
    throw Error("Разметка не совпадает с текстом публикации");
  const composed = caption ? partsHtml(caption) : undefined;
  const html =
    composed?.html ??
    (previous?.text === text
      ? previous.html
      : escapeHtml(text)
          .replace(
            /https?:\/\/[^\s<>]+/g,
            (url) => '<a href="' + url + '">' + url + "</a>",
          )
          .replaceAll("\n", "<br>"));
  const version = createHash("sha256").update(html).update(bytes).digest("hex");
  await storePost(
    {
      version,
      text,
      html,
      mime,
      image: bytes,
      bold: composed?.bold ?? (previous?.text === text ? previous.bold : 0),
    },
    client,
  );
  return version;
}

async function releaseUnusedBanners(config: Catalog, client: pg.PoolClient) {
  const retained = config.campaigns.map((c) => c.version).filter(Boolean);
  await client.query(
    "UPDATE max26_material SET image=NULL WHERE workspace=$1 AND image IS NOT NULL AND NOT (version=ANY($2::text[]))",
    [workspace, retained],
  );
}

export async function deleteArchivedCampaign(config: Catalog, id: number) {
  const item = config.campaigns.find((c) => c.id === id);
  if (!item || item.status !== "archived")
    throw Error("Удалить можно только рассылку из архива.");
  const updated = {
    ...config,
    lastCampaignId: Math.max(
      config.lastCampaignId ?? 0,
      ...config.campaigns.map((c) => c.id),
    ),
    campaigns: config.campaigns.filter((c) => c.id !== id),
  };
  const client = await db.connect();
  try {
    await client.query("BEGIN");
    await saveCatalog(updated, client);
    await releaseUnusedBanners(updated, client);
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

export async function saveCampaign(
  config: Catalog,
  item: Mailing,
  old: Mailing | undefined,
  image?: string | null,
  caption?: CaptionPart[],
) {
  const client = await db.connect();
  try {
    await client.query("BEGIN");
    const locked = await client.query(
      "SELECT revision FROM max26_catalog WHERE workspace=$1 FOR UPDATE",
      [workspace],
    );
    if (locked.rows[0]?.revision !== config.revision)
      throw Error("Данные изменились. Откройте форму заново.");
    if (image === null) {
      if (!old?.version) throw Error("Баннер уже удалён");
      item.status = "draft";
      item.version = "";
      item.captionVersion = old.version;
    } else if (old && !old.version && !image) {
      item.version = "";
      item.captionVersion = old.captionVersion;
    } else {
      item.version = await editPost(client, item.text, old, image, caption);
    }
    if (old) Object.assign(old, item, { captionVersion: item.captionVersion });
    else {
      config.campaigns.push(item);
      config.lastCampaignId = item.id;
    }
    await saveCatalog(config, client);
    await releaseUnusedBanners(config, client);
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}
