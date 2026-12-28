CREATE TABLE IF NOT EXISTS max26_post_preview (
  workspace text NOT NULL,
  url text NOT NULL,
  content text NOT NULL,
  thumbnails jsonb NOT NULL,
  PRIMARY KEY (workspace, url)
);
