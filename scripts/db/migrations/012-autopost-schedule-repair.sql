-- A previous startup could have restored the obsolete check alongside the new one.
DO $$
BEGIN
  IF EXISTS (
    SELECT FROM pg_constraint WHERE conrelid = 'max26_autopost'::regclass
      AND conname = 'max26_autopost_scheduled_kind' AND convalidated
  ) AND EXISTS (
    SELECT FROM pg_constraint WHERE conrelid = 'max26_autopost'::regclass
      AND conname = 'max26_autopost_schedule_kind'
  ) THEN
    ALTER TABLE max26_autopost DROP CONSTRAINT IF EXISTS max26_autopost_schedule_kind;
  END IF;
END $$;
