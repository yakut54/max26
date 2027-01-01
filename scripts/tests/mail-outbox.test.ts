import test from "node:test";
import assert from "node:assert/strict";
import pg from "pg";
import { ensureSchema } from "../db/migrate.ts";
import { claimMailJobs, enqueueMail, markFailed, processMailQueue } from "../mail/outbox.ts";

const connectionString = process.env.DATABASE_URL;

test("mail outbox rate-limits, retries and marks delivery", {
  skip: !connectionString,
}, async () => {
  const schema = "mail_outbox_test_" + process.pid;
  const admin = new pg.Pool({ connectionString });
  const pool = new pg.Pool({ connectionString, options: "-c search_path=" + schema });
  try {
    await admin.query("DROP SCHEMA IF EXISTS " + schema + " CASCADE");
    await admin.query("CREATE SCHEMA " + schema);
    await ensureSchema(pool);
    const first = await enqueueMail({
      template: "confirm_email", recipient: "user@example.test", token: "one",
    }, pool);
    assert.ok(first);
    const limited = await enqueueMail({
      template: "confirm_email", recipient: "USER@example.test", token: "two",
    }, pool);
    assert.equal(limited, undefined);
    const other = await enqueueMail({
      template: "reset_password", recipient: "user@example.test", token: "three",
    }, pool);
    assert.ok(other);

    const claimed = await claimMailJobs(10, pool);
    assert.equal(claimed.length, 2);
    for (const job of claimed) {
      await markFailed(job.id, job.attempts, "temporary", 2, pool);
      const row = await pool.query("SELECT status, next_at > now() AS delayed FROM mail_outbox WHERE id=$1", [job.id]);
      assert.equal(row.rows[0].status, "pending");
      assert.equal(row.rows[0].delayed, true);
    }
    await pool.query("UPDATE mail_outbox SET next_at = now() - interval '1 second'");

    const logged: string[] = [];
    const config = {
      host: "127.0.0.1", port: 1, tls: "none" as const,
      from: "noreply@max26.exali54.ru", appUrl: "https://max26.exali54.ru",
    };
    const sent: Array<{ to: string; subject: string }> = [];
    const result = await processMailQueue({
      pool, config, maxAttempts: 2,
      send: async (_config, message) => {
        if (message.to === "user@example.test" && message.subject.includes("Восстановление")) throw Error("SMTP error 451");
        sent.push({ to: message.to, subject: message.subject });
      },
      log: (_level, message) => logged.push(message),
    });
    assert.deepEqual(result, { claimed: 2, sent: 1 });
    assert.equal(sent.length, 1);
    assert.match(sent[0]!.subject, /Подтвердите почту/);
    const rows = await pool.query("SELECT template, status, attempts FROM mail_outbox ORDER BY template");
    assert.deepEqual(rows.rows, [
      { template: "confirm_email", status: "sent", attempts: 2 },
      { template: "reset_password", status: "failed", attempts: 2 },
    ]);
    assert.deepEqual(logged, ["Mail delivery failed"]);
  } finally {
    await pool.end().catch(() => {});
    await admin.query("DROP SCHEMA IF EXISTS " + schema + " CASCADE").catch(() => {});
    await admin.end();
  }
});
