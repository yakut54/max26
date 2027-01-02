ALTER TABLE workspaces ADD COLUMN IF NOT EXISTS max_account text;
CREATE UNIQUE INDEX IF NOT EXISTS max26_bound_account ON workspaces(max_account)
  WHERE max_account IS NOT NULL;
