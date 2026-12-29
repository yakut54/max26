DO $$
BEGIN
  IF NOT EXISTS (
    SELECT FROM pg_constraint WHERE conrelid = 'max26_autopost'::regclass
      AND conname = 'max26_autopost_scheduled_kind'
  ) THEN
    ALTER TABLE max26_autopost
      DROP CONSTRAINT IF EXISTS max26_autopost_schedule_kind,
      ADD CONSTRAINT max26_autopost_scheduled_kind CHECK (
        (kind IN ('greeting','banner','scheduled') AND slot IS NULL)
        OR (kind IN ('listing','image','link') AND slot IS NOT NULL)
      );
  END IF;
END $$;
CREATE UNIQUE INDEX IF NOT EXISTS max26_autopost_scheduled_time
  ON max26_autopost(workspace,target,planned_at)
  WHERE kind='scheduled' AND state<>'cancelled';
