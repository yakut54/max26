import Fastify from "fastify";
import { setTimeout as sleep } from "node:timers/promises";
import { db } from "./db/catalog-data.ts";
import { isSmtpConfigured } from "./mail/config.ts";
import { processMailQueue } from "./mail/outbox.ts";

const interval = Number(process.env.JOBS_INTERVAL_MS ?? 5000);
const app = Fastify({
  logger: {
    level: process.env.LOG_LEVEL ?? "info",
    redact: { paths: ["req.headers.authorization", "req.headers.cookie"], censor: "[redacted]" },
  },
});

async function runOnce() {
  if (!isSmtpConfigured()) return;
  const result = await processMailQueue({
    log: (level, message, meta) => {
      if (level === "error") app.log.error({ ...meta }, message);
      else app.log.info({ ...meta }, message);
    },
  });
  if (result.claimed) app.log.info({ claimed: result.claimed, sent: result.sent }, "Mail queue processed");
}

if (import.meta.main) {
  let stopping = false;
  if (!isSmtpConfigured()) app.log.warn("SMTP is not configured. Mail queue is idle.");
  for (const signal of ["SIGTERM", "SIGINT"] as const) {
    process.once(signal, () => { stopping = true; });
  }
  while (!stopping) {
    try {
      await runOnce();
    } catch (error) {
      app.log.error({ reason: error instanceof Error ? error.message : "unknown" }, "Mail queue failed");
    }
    await sleep(interval);
  }
  await app.close();
  await db.end();
}
