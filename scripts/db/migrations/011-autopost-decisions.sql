ALTER TABLE max26_autopost
  ADD COLUMN IF NOT EXISTS planned_kind text,
  ADD COLUMN IF NOT EXISTS checks jsonb;
ALTER TABLE max26_autopost_attempt
  ADD COLUMN IF NOT EXISTS planned_kind text,
  ADD COLUMN IF NOT EXISTS cycle_size integer,
  ADD COLUMN IF NOT EXISTS checks jsonb;
