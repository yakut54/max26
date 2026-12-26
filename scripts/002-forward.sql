CREATE TABLE IF NOT EXISTS max26_forward (
  workspace text NOT NULL,
  recipient text NOT NULL,
  source_chat text NOT NULL,
  source_key text NOT NULL,
  fingerprint text NOT NULL,
  trip jsonb NOT NULL,
  state text NOT NULL CHECK (state IN ('pending', 'confirmed')),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (workspace, recipient, source_chat, source_key)
);
