DO $$
BEGIN
  IF NOT EXISTS (
    SELECT FROM pg_constraint WHERE conrelid = 'max26_autopost'::regclass
      AND conname IN ('max26_autopost_schedule_kind', 'max26_autopost_scheduled_kind')
  ) THEN
    ALTER TABLE max26_autopost
      DROP CONSTRAINT IF EXISTS max26_autopost_kind_check,
      DROP CONSTRAINT IF EXISTS max26_autopost_check,
      ADD CONSTRAINT max26_autopost_schedule_kind CHECK (
        (kind IN ('greeting','banner') AND slot IS NULL)
        OR (kind IN ('listing','image','link') AND slot IS NOT NULL)
      );
  END IF;
END $$;
CREATE UNIQUE INDEX IF NOT EXISTS max26_autopost_daily_banner
  ON max26_autopost(workspace,target,((planned_at + 25200000) / 86400000))
  WHERE kind='banner' AND state<>'cancelled';
