CREATE TABLE IF NOT EXISTS max26_autopost (
  id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  workspace text NOT NULL,
  target text NOT NULL,
  kind text NOT NULL CHECK (kind IN ('listing','image','link','greeting')),
  slot integer CHECK (slot BETWEEN 0 AND 9),
  planned_at bigint NOT NULL,
  at bigint NOT NULL,
  state text NOT NULL CHECK (state IN ('pending','confirmed','cancelled')),
  source text NOT NULL,
  fingerprint text NOT NULL,
  content text NOT NULL,
  photo_count integer NOT NULL CHECK (photo_count >= 0),
  trip jsonb,
  post_url text,
  CHECK ((slot IS NULL) = (kind = 'greeting'))
);
CREATE UNIQUE INDEX IF NOT EXISTS max26_autopost_pending
  ON max26_autopost(workspace,target) WHERE state='pending';
CREATE UNIQUE INDEX IF NOT EXISTS max26_autopost_material
  ON max26_autopost(workspace,target,kind,fingerprint,((at + 25200000) / 86400000))
  WHERE state <> 'cancelled';
CREATE INDEX IF NOT EXISTS max26_autopost_history
  ON max26_autopost(workspace,target,id DESC);
