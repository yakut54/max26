import { randomUUID } from "node:crypto";
import { setTimeout as wait } from "node:timers/promises";
import { db } from "./db/catalog.ts";
import { currentWorkspace } from "./db/workspace.ts";
import { createBrowserClient, type BrowserHealth } from "./server/browser-client.ts";
import { flushSpool, logEvent } from "./events/event-store.ts";
import { errorLabel } from "./events/event-model.ts";
import { formatTime } from "./scheduler/scheduler.ts";

type Status = {
  active: boolean;
  paused: boolean;
  stopped: boolean;
  age: number;
  running: boolean;
};

export function detectFailure(status: Status, health?: BrowserHealth) {
  if (!status.active || status.paused || status.stopped) return;
  if (!health) return "Сервис браузера недоступен";
  if (!health.database) return "Нет связи с PostgreSQL";
  if (!health.worker || !status.running) return "Планировщик остановлен";
  if (status.age >= 60000) return "Планировщик не отвечает более минуты";
}

async function status(): Promise<Status | undefined> {
  const result = await db.query<Status>(`
    SELECT (c.settings->'autopost'->>'status'='active' OR EXISTS (
      SELECT 1 FROM jsonb_array_elements(c.settings->'campaigns') m
      WHERE m->>'status'='active' AND NOT EXISTS (
        SELECT 1 FROM max26_pause p WHERE p.workspace=c.workspace AND p.scope=m->>'id' AND p.paused
      )
    )) AS active, COALESCE(p.paused,false) AS paused, COALESCE(f.stopped,false) AS stopped,
      s.state->'run'->>'status'='running' AS running,
      extract(epoch FROM now()-s.updated_at)::float8 * 1000 AS age
    FROM max26_workspace_state s JOIN max26_catalog c USING(workspace)
    LEFT JOIN max26_pause p ON p.workspace=s.workspace AND p.scope='all'
    LEFT JOIN max26_automation_flag f ON f.workspace=s.workspace
    WHERE s.workspace=$1`, [currentWorkspace()]);
  return result.rows[0];
}

async function notify(text: string) {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  const chat = process.env.TELEGRAM_CHAT_ID;
  if (!token || !chat) return;
  const response = await fetch("https://api.telegram.org/bot" + token + "/sendMessage", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ chat_id: chat, text }),
    signal: AbortSignal.timeout(5000),
  });
  if (!response.ok) throw Error("Delivery failed");
}

export function createMonitor() {
  const browser = createBrowserClient();
  let incident: { id: string; at: number; reason: string } | undefined;
  let last: string | undefined;
  return async () => {
    const now = Date.now();
    let reason: string | undefined;
    let suspended = false;
    try {
      const current = await status();
      if (last?.startsWith("Ошибка проверки PostgreSQL")) await flushSpool();
      suspended = !current || !current.active || current.paused || current.stopped;
      if (current && !suspended) reason = detectFailure(current, await browser.health().catch(() => undefined));
    } catch (error) {
      reason = "Ошибка проверки PostgreSQL · " + errorLabel(error);
    }
    if (last === reason) return;
    last = reason;
    if (!incident && !reason) return;
    incident ??= { id: randomUUID(), at: now, reason: reason! };
    const duration = Math.round((now - incident.at) / 1000);
    const message = reason ?? (suspended ? "Контроль приостановлен" : "Работа восстановлена");
    const detail = "Сбой " + incident.id + " · " + incident.reason + " · " + duration + " сек.";
    const event = { scope: "system" as const, stage: "Контроль планировщика", detail };
    await logEvent({ ...event, level: reason ? "error" : "info", message });
    if (!reason) incident = undefined;
    if (suspended) return;
    try {
      await notify("max26 · " + formatTime(now) + " по Новосибирску\n" + message + "\n" + detail);
    } catch {
      await logEvent({ ...event, level: "warning", message: "Не удалось отправить уведомление в Telegram" });
    }
  };
}

if (import.meta.main) {
  const check = createMonitor();
  while (true) {
    await check();
    await wait(15000);
  }
}
