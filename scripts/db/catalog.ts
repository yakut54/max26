import { bannerDay, bannerVersions, maxBanners } from "../admin/banners.ts";
import type pg from "pg";
import { createHash } from "node:crypto";
import type { Catalog, Mailing } from "../admin/admin-model.ts";
import { db, material, saveCatalog, storePost } from "./catalog-data.ts";
import { currentWorkspace } from "./workspace.ts";

export { db, material, saveCatalog, catalog, seed } from "./catalog-data.ts";
export { validateCampaign, validateSchedule } from "./catalog-validation.ts";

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
  const workspace = currentWorkspace();
  const previous = old?.version
    ? await material(old.version, client, workspace)
    : old?.captionVersion
      ? (
          await client.query(
            "SELECT caption AS text,html,bold FROM max26_material WHERE workspace=$1 AND version=$2",
            [workspace, old.captionVersion],
          )
        ).rows[0]
      : undefined;
  if (!image && !caption && previous?.text === text && old?.version) return old.version;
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
    workspace,
  );
  return version;
}

async function releaseUnusedBanners(config: Catalog, client: pg.PoolClient) {
  const retained = config.campaigns.flatMap(bannerVersions);
  await client.query(
    "UPDATE max26_material SET image=NULL WHERE workspace=$1 AND image IS NOT NULL AND NOT (version=ANY($2::text[]))",
    [currentWorkspace(), retained],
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
  banners?: string[],
) {
  const workspace = currentWorkspace();
  const client = await db.connect();
  try {
    await client.query("BEGIN");
    const locked = await client.query(
      "SELECT revision FROM max26_catalog WHERE workspace=$1 FOR UPDATE",
      [workspace],
    );
    if (locked.rows[0]?.revision !== config.revision)
      throw Error("Данные изменились. Откройте форму заново.");
    const existing = old ? bannerVersions(old) : [];
    if (banners !== undefined && (!Array.isArray(banners) || image !== undefined))
      throw Error("Проверьте список баннеров.");
    const requested = banners ?? (image === null ? [] : image ? [image] : existing);
    if (requested.length > maxBanners)
      throw Error("Добавьте до " + maxBanners + " баннеров.");
    const versions: string[] = [];
    for (const value of requested) {
      if (typeof value !== "string" || (!existing.includes(value) && !value.startsWith("data:image/")))
        throw Error("Выберите баннер из этой рассылки или загрузите новый файл.");
      const saved = existing.includes(value);
      const previous = saved && old ? { ...old, version: value } : old;
      const version = await editPost(client,item.text,previous,saved ? undefined : value,caption);
      if (versions.includes(version)) throw Error("Этот баннер уже добавлен.");
      versions.push(version);
    }
    item.version = versions[0] ?? "";
    item.extraBanners = versions.length > 1 ? versions.slice(1) : undefined;
    item.captionVersion = item.version ? undefined : old?.version || old?.captionVersion;
    if (!item.version) item.status = "draft";
    item.bannerMode = versions.length > 1 ? item.bannerMode ?? "random" : undefined;
    const sameOrder = existing.length === versions.length && existing.every((v,i) => v === requested[i]);
    item.bannerStartDay = item.bannerMode === "daily"
      ? (sameOrder && old?.bannerMode === "daily" ? old.bannerStartDay : undefined)
        ?? bannerDay(Math.max(Date.now(), item.startsAt ?? 0))
      : undefined;
    if (old) Object.assign(old, item);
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
