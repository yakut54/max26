CREATE TABLE IF NOT EXISTS max26_autopost_attempt (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  workspace text NOT NULL,
  target text NOT NULL,
  at bigint NOT NULL,
  slot integer,
  kind text NOT NULL,
  result text NOT NULL CHECK (result IN ('confirmed','failed','pending','skipped')),
  reason text,
  retry_at bigint
);
CREATE INDEX IF NOT EXISTS max26_autopost_attempt_history
  ON max26_autopost_attempt(workspace,target,id DESC);
