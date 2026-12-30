ALTER TABLE max26_autopost
  ADD COLUMN IF NOT EXISTS review jsonb,
  DROP CONSTRAINT IF EXISTS max26_autopost_state_check,
  ADD CONSTRAINT max26_autopost_state_check
    CHECK (state IN ('pending','confirmed','cancelled','unconfirmed'));
