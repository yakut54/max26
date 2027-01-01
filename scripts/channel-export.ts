import { readFile, rename, writeFile } from "node:fs/promises";
import type { Catalog } from "./admin/admin-model.ts";

type Chat = Pick<Catalog["chats"][number], "name" | "archived">;

export function channelNames(chats: Chat[]) {
  return chats.filter(chat => !chat.archived).map(chat => chat.name);
}

export async function exportChannels(chats: Chat[], file = new URL("../channels.json", import.meta.url)) {
  const names = channelNames(chats);
  const content = JSON.stringify(names, null, 2) + "\n";
  const previous = await readFile(file, "utf8").catch((error: NodeJS.ErrnoException) => {
    if (error.code !== "ENOENT") throw error;
    return "";
  });
  if (previous === content) return names.length;
  const temp = new URL(file.href + "." + process.pid + ".tmp");
  await writeFile(temp, content, { encoding: "utf8", flush: true });
  await rename(temp, file);
  return names.length;
}

if (import.meta.main) {
  const { catalog, db } = await import("./db/catalog.ts");
  try {
    const config = await catalog();
    if (!config) throw Error("Missing catalog");
    const chats: Chat[] = config.chats.map(({ name, archived }) => ({ name, archived }));
    console.log("channels.json · Чатов в списке — " + await exportChannels(chats));
  } finally {
    await db.end();
  }
}
