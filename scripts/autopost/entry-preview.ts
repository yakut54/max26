import { catalog } from "../db/catalog.ts";
import { readPublicPreview } from "./autopost-inspect.ts";
import { autoHistory, pictures, storedPreview } from "./autopost-store.ts";
import type { AutoEntry, PostPreview } from "./autopost-model.ts";

async function entryPhotos(entry: AutoEntry): Promise<string[]> {
  if (entry.kind === "image") {
    const image = (await pictures()).get(entry.fingerprint);
    if (image) return ["data:" + image.type + ";base64," + image.data];
  }
  if (entry.kind === "link") {
    const saved = await storedPreview(entry.source);
    if (saved?.thumbnails.length === entry.photoCount) return saved.thumbnails;
  }
  const url = entry.postUrl ?? (entry.kind === "link" ? entry.source : undefined);
  if (!url) return [];
  const preview = await readPublicPreview(url);
  return preview.thumbnails.length === entry.photoCount ? preview.thumbnails : [];
}

export async function previewEntry(id?: number): Promise<PostPreview> {
  if (!id || !Number.isSafeInteger(id) || id < 1) throw Error("Укажите номер публикации.");
  const config = (await catalog())?.autopost;
  const history = config ? await autoHistory(config) : [];
  const entry = history.find(row => row.id === id && row.state === "confirmed" && row.slot !== null);
  if (!entry) throw Error("Публикация недоступна.");
  const thumbnails = entry.photoCount ? await entryPhotos(entry).catch(() => []) : [];
  return { text: entry.content, thumbnails };
}
