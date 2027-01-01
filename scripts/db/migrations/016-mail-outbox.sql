ALTER TABLE mail_outbox ADD COLUMN IF NOT EXISTS recipient text NOT NULL DEFAULT '';

CREATE INDEX IF NOT EXISTS mail_outbox_rate_idx
  ON mail_outbox(recipient, template, created_at DESC);
