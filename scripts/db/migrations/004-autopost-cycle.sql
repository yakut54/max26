ALTER TABLE max26_autopost ADD COLUMN IF NOT EXISTS cycle_size integer NOT NULL DEFAULT 10;
DO $$
BEGIN
  IF NOT EXISTS (SELECT FROM pg_constraint WHERE conrelid = 'max26_autopost'::regclass AND conname = 'max26_autopost_cycle_bounds') THEN
    ALTER TABLE max26_autopost DROP CONSTRAINT IF EXISTS max26_autopost_slot_check,
      ADD CONSTRAINT max26_autopost_cycle_bounds CHECK (cycle_size BETWEEN 1 AND 30 AND (slot IS NULL OR slot >= 0 AND slot < cycle_size));
  END IF;
END $$;
