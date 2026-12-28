import { execFile } from "node:child_process";
import { readFile, rename, writeFile } from "node:fs/promises";
import { promisify } from "node:util";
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
  const query = `import {catalog, db} from './scripts/db/catalog.ts';
    try {
      const config = await catalog();
      if (!config) throw Error('Missing catalog');
      console.log(JSON.stringify(config.chats.map(({name, archived}) => ({name, archived}))));
    } finally { await db.end(); }`;
  const { stdout } = await promisify(execFile)("docker", [
    "compose", "exec", "-T", "browser", "node", "--input-type=module", "-e", query,
  ], { encoding: "utf8", windowsHide: true });
  const chats: Chat[] = JSON.parse(stdout);
  if (!Array.isArray(chats) || chats.some(chat => typeof chat.name !== "string" || typeof chat.archived !== "boolean"))
    throw Error("Проверьте каталог чатов в PostgreSQL.");
  console.log("channels.json · Чатов в списке — " + await exportChannels(chats));
}
