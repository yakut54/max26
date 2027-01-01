import type pg from "pg";
import { db } from "../db/catalog-data.ts";
import { ensureSchema } from "../db/migrate.ts";
import { smtpConfigFromEnv, type SmtpConfig } from "./config.ts";
import { validEmail } from "./message.ts";
import { sendMail } from "./smtp.ts";
import { renderMail, type MailTemplate } from "./templates.ts";

export type MailJob = {
  id: string;
  user_id: string | null;
  template: MailTemplate;
  recipient: string;
  payload: { token?: string };
  attempts: number;
};

export async function enqueueMail(input: {
  userId?: string | null;
  template: MailTemplate;
  recipient: string;
  token: string;
}, pool: pg.Pool = db): Promise<string | undefined> {
  const recipient = input.recipient.trim().toLowerCase();
  if (!validEmail(recipient)) throw Error("Invalid recipient");
  await ensureSchema(pool);
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("SELECT pg_advisory_xact_lock(hashtext($1))", [recipient + ":" + input.template]);
    const recent = await client.query(
      "SELECT 1 FROM mail_outbox WHERE recipient=$1 AND template=$2 AND created_at > now() - interval '1 minute'",
      [recipient, input.template],
    );
    if (recent.rowCount) {
      await client.query("COMMIT");
      return undefined;
    }
    const inserted = await client.query<{ id: string }>(
      `INSERT INTO mail_outbox(user_id, template, recipient, payload)
       VALUES ($1, $2, $3, $4) RETURNING id`,
      [input.userId ?? null, input.template, recipient, { token: input.token }],
    );
    await client.query("COMMIT");
    return inserted.rows[0]?.id;
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}

export function retryDelayMinutes(attempts: number) {
  return [1, 5, 15, 60, 240][Math.min(Math.max(attempts, 1), 5) - 1]!;
}

export async function claimMailJobs(limit = 10, pool: pg.Pool = db) {
  const result = await pool.query<MailJob>(
    `UPDATE mail_outbox SET attempts = attempts + 1, next_at = now() + interval '5 minutes'
     WHERE id IN (
       SELECT id FROM mail_outbox
       WHERE status = 'pending' AND next_at <= now()
       ORDER BY next_at LIMIT $1 FOR UPDATE SKIP LOCKED
     ) RETURNING id, user_id, template, recipient, payload, attempts`,
    [limit],
  );
  return result.rows;
}

export async function markSent(id: string, pool: pg.Pool = db) {
  await pool.query(
    "UPDATE mail_outbox SET status='sent', sent_at=now(), last_error=NULL WHERE id=$1",
    [id],
  );
}

export async function markFailed(id: string, attempts: number, error: string, maxAttempts: number, pool: pg.Pool = db) {
  const status = attempts >= maxAttempts ? "failed" : "pending";
  const delay = retryDelayMinutes(attempts);
  await pool.query(
    `UPDATE mail_outbox SET status=$2, next_at=now()+($3 * interval '1 minute'), last_error=$4
     WHERE id=$1`,
    [id, status, delay, error.slice(0, 500)],
  );
}

export type MailLogger = (level: "info" | "error", message: string, meta?: Record<string, unknown>) => void;

export async function processMailQueue(options: {
  pool?: pg.Pool;
  config?: SmtpConfig;
  send?: typeof sendMail;
  limit?: number;
  maxAttempts?: number;
  log?: MailLogger;
} = {}) {
  const pool = options.pool ?? db;
  const config = options.config ?? smtpConfigFromEnv();
  const jobs = await claimMailJobs(options.limit ?? 10, pool);
  let sent = 0;
  for (const job of jobs) {
    try {
      const token = typeof job.payload?.token === "string" ? job.payload.token : "";
      if (!token) throw Error("Missing token");
      const template = job.template === "confirm_email" || job.template === "reset_password" ? job.template : undefined;
      if (!template) throw Error("Unknown template");
      const rendered = renderMail(template, config.appUrl, token);
      await (options.send ?? sendMail)(config, { to: job.recipient, ...rendered });
      await markSent(job.id, pool);
      sent++;
    } catch (error) {
      const message = error instanceof Error ? error.message : "Mail failed";
      await markFailed(job.id, job.attempts, message, options.maxAttempts ?? 5, pool);
      options.log?.("error", "Mail delivery failed", { id: job.id, attempts: job.attempts });
    }
  }
  return { claimed: jobs.length, sent };
}
