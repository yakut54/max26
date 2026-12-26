CREATE TABLE IF NOT EXISTS max26_forward (
  workspace text NOT NULL,
  recipient text NOT NULL,
  source_chat text NOT NULL,
  source_key text NOT NULL,
  fingerprint text NOT NULL,
  message_text text,
  trip jsonb NOT NULL,
  state text NOT NULL CHECK (state IN ('pending', 'confirmed')),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (workspace, recipient, source_chat, source_key)
);
ALTER TABLE max26_forward ADD COLUMN IF NOT EXISTS message_text text;
