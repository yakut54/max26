CREATE TABLE IF NOT EXISTS max26_catalog (
  workspace text PRIMARY KEY,
  revision integer NOT NULL DEFAULT 1,
  settings jsonb NOT NULL
);
CREATE TABLE IF NOT EXISTS max26_material (
  workspace text NOT NULL,
  version text NOT NULL,
  caption text NOT NULL,
  html text NOT NULL,
  mime text NOT NULL,
  bold integer NOT NULL,
  image bytea,
  PRIMARY KEY (workspace, version)
);
ALTER TABLE max26_material ALTER COLUMN image DROP NOT NULL;
CREATE TABLE IF NOT EXISTS max26_post_link (
  workspace text NOT NULL,
  ref text NOT NULL,
  url text NOT NULL,
  PRIMARY KEY (workspace, ref)
);
