-- Application runtime sessions and immutable event snapshots (R3). Add-only and idempotent.
-- Rollback: DROP TABLE IF EXISTS metaontoos_application.runs;
-- Manual, after all writers stop; then remove 0047_application_runs.sql from backend/migrations/manifest.json.
CREATE TABLE IF NOT EXISTS metaontoos_application.runs (
 workspace_id text NOT NULL REFERENCES metaontoos_ontology.workspaces(id),
 id uuid NOT NULL,
 account_id uuid NOT NULL,
 app_id uuid NOT NULL,
 status text NOT NULL CHECK(status IN ('active','closed')),
 record jsonb NOT NULL CHECK(jsonb_typeof(record)='object'),
 PRIMARY KEY(workspace_id,id),
 FOREIGN KEY(workspace_id,app_id) REFERENCES metaontoos_application.apps(workspace_id,id)
);
CREATE UNIQUE INDEX IF NOT EXISTS runs_one_active_per_account_app
 ON metaontoos_application.runs(workspace_id,account_id,app_id) WHERE status='active';
DO $$ BEGIN
 ALTER TABLE metaontoos_application.runs ENABLE ROW LEVEL SECURITY;
 ALTER TABLE metaontoos_application.runs FORCE ROW LEVEL SECURITY;
 IF NOT EXISTS(SELECT FROM pg_policies WHERE schemaname='metaontoos_application' AND tablename='runs' AND policyname='workspace_scope') THEN
  CREATE POLICY workspace_scope ON metaontoos_application.runs TO metaontoos_ontology_app USING(workspace_id=current_setting('metaontoos.workspace_id',true) AND EXISTS(SELECT FROM metaontoos_ontology.workspaces w WHERE w.id=workspace_id)) WITH CHECK(workspace_id=current_setting('metaontoos.workspace_id',true) AND EXISTS(SELECT FROM metaontoos_ontology.workspaces w WHERE w.id=workspace_id));
 END IF;
 REVOKE ALL ON metaontoos_application.runs FROM PUBLIC,metaontoos_ontology_app;
 GRANT SELECT,INSERT,UPDATE ON metaontoos_application.runs TO metaontoos_ontology_app;
END $$;
