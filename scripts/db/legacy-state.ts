import { access, readFile, rename, unlink, writeFile } from "node:fs/promises";
import { LEGACY_WORKSPACE } from "./workspace.ts";

function profileDir() {
  return process.env.MAX26_PROFILE_DIR ?? "/profile";
}

export function profilePath(name: string) {
  return profileDir() + "/" + name;
}

export async function legacyFile(name: string) {
  return readFile(profilePath(name), "utf8").catch((error: NodeJS.ErrnoException) => {
    if (error.code === "ENOENT") return undefined;
    throw error;
  });
}

export async function legacyStopFile() {
  return access(profilePath("max26-stop")).then(() => true, () => false);
}

// Mirror legacy workspace state for an old worker image during the transition.
// PostgreSQL stays the source of truth. Missing profile directory means no mirror.
export async function mirrorLegacy(workspace: string, name: string, content?: string) {
  if (workspace !== LEGACY_WORKSPACE) return;
  if (!await access(profileDir()).then(() => true, () => false)) return;
  const path = profilePath(name);
  if (content === undefined) {
    await unlink(path).catch((error: NodeJS.ErrnoException) => {
      if (error.code !== "ENOENT") throw error;
    });
    return;
  }
  const temporary = path + "." + process.pid + ".tmp";
  await writeFile(temporary, content, { mode: 0o600, flush: true });
  await rename(temporary, path);
}
