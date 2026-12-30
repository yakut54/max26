CREATE TABLE IF NOT EXISTS max26_paid_material (
  workspace text NOT NULL,
  target text NOT NULL,
  url text NOT NULL,
  material jsonb NOT NULL,
  PRIMARY KEY (workspace, target, url)
);

ALTER TABLE max26_autopost ADD COLUMN IF NOT EXISTS preparation jsonb;
