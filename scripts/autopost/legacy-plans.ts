import { db } from "../db/catalog.ts";
import { currentWorkspace } from "../db/workspace.ts";
import { kindLabels, type AutoEntry, type Kind } from "./autopost-model.ts";

const kinds: Kind[] = ["listing", "image", "link"];

export function restorePlans(entries: AutoEntry[], details: string[]) {
  const byId = new Map(entries.map(entry => [entry.id, entry]));
  for (const detail of details) {
    const match = detail.match(/Позиция (\d+) из (\d+) · (Объявление|Картинка|Перепост) · Публикация №(\d+)(?: · |$)/u);
    if (!match) continue;
    const entry = byId.get(Number(match[4]));
    if (!entry || entry.plannedKind || entry.slot === null || entry.slot + 1 !== Number(match[1]) ||
        entry.cycleSize !== Number(match[2])) continue;
    entry.plannedKind = kinds.find(kind => kindLabels[kind] === match[3]);
  }
}

// Only old records need the original confirmation event. Never infer a plan from current settings.
export async function restoreLegacyPlans(entries: AutoEntry[], target: string) {
  const missing = entries.filter(entry => entry.slot !== null && !entry.plannedKind && entry.state === "confirmed");
  if (!missing.length) return;
  const result = await db.query<{detail:string}>(`SELECT detail FROM max26_event
    WHERE workspace=$1 AND scope='auto' AND chat_id=$2 AND at >= $3
      AND stage='Подтверждение отправки' AND message='MAX подтвердил публикацию'
      AND detail IS NOT NULL`, [currentWorkspace(), target, Math.min(...missing.map(entry => entry.at)) - 60000]);
  restorePlans(missing, result.rows.map(row => row.detail));
}
