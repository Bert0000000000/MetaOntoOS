-- Durable evidence for semantic-service calls. The table records who called, which surface,
-- route template, status and duration; it never stores query strings, bodies or credentials.
--
-- Rollback: drop the table (DROP TABLE metaontoos_data.service_calls). No other object depends on it.
CREATE TABLE IF NOT EXISTS metaontoos_data.service_calls (
  workspace_id text NOT NULL REFERENCES metaontoos_ontology.workspaces(id) ON DELETE CASCADE,
  id uuid NOT NULL,
  at timestamptz NOT NULL DEFAULT now(),
  principal_id text NOT NULL CHECK(length(principal_id) BETWEEN 1 AND 200),
  surface text NOT NULL CHECK(surface IN ('semantic','kernel')),
  method text NOT NULL CHECK(method IN ('GET','POST','PUT','DELETE')),
  path text NOT NULL CHECK(length(path) BETWEEN 1 AND 300),
  status integer NOT NULL CHECK(status BETWEEN 100 AND 599),
  duration_ms integer NOT NULL CHECK(duration_ms >= 0),
  operation_id text CHECK(operation_id IS NULL OR length(operation_id) BETWEEN 1 AND 200),
  PRIMARY KEY(workspace_id,id)
);
CREATE INDEX IF NOT EXISTS service_calls_recent ON metaontoos_data.service_calls(workspace_id,at DESC,id);
ALTER TABLE metaontoos_data.service_calls ENABLE ROW LEVEL SECURITY;
ALTER TABLE metaontoos_data.service_calls FORCE ROW LEVEL SECURITY;
DO $$ BEGIN
  IF NOT EXISTS(SELECT FROM pg_policies WHERE schemaname='metaontoos_data' AND tablename='service_calls' AND policyname='workspace_scope') THEN
    CREATE POLICY workspace_scope ON metaontoos_data.service_calls TO metaontoos_ontology_app
      USING(workspace_id=current_setting('metaontoos.workspace_id',true))
      WITH CHECK(workspace_id=current_setting('metaontoos.workspace_id',true));
  END IF;
END $$;
REVOKE ALL ON metaontoos_data.service_calls FROM PUBLIC,metaontoos_ontology_app;
GRANT SELECT,INSERT ON metaontoos_data.service_calls TO metaontoos_ontology_app;
