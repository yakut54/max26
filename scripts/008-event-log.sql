CREATE TABLE IF NOT EXISTS max26_event (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  workspace text NOT NULL,
  event_id uuid NOT NULL,
  at bigint NOT NULL,
  scope text NOT NULL CHECK (scope IN ('mailing','auto','system')),
  level text NOT NULL CHECK (level IN ('info','warning','error')),
  campaign integer,
  chat_id text,
  chat_name text,
  stage text NOT NULL,
  message text NOT NULL,
  detail text,
  UNIQUE (workspace,event_id)
);
CREATE INDEX IF NOT EXISTS max26_event_history ON max26_event(workspace,at DESC,id DESC);
CREATE INDEX IF NOT EXISTS max26_event_filter ON max26_event(workspace,scope,level,at DESC);
