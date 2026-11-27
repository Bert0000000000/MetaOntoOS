-- Application authoring aggregate (D1). Add-only and idempotent.
-- Rollback: DROP TABLE IF EXISTS metaontoos_application.apps;
-- Manual, after all writers stop; then remove 0045_application_authoring.sql from backend/migrations/manifest.json.
CREATE SCHEMA IF NOT EXISTS metaontoos_application;
REVOKE ALL ON SCHEMA metaontoos_application FROM PUBLIC;
GRANT USAGE ON SCHEMA metaontoos_application TO metaontoos_ontology_app;
CREATE TABLE IF NOT EXISTS metaontoos_application.apps (
 workspace_id text NOT NULL REFERENCES metaontoos_ontology.workspaces(id),
 id uuid NOT NULL,
 record jsonb NOT NULL CHECK(jsonb_typeof(record)='object'),
 PRIMARY KEY(workspace_id,id)
);
DO $$ BEGIN
 ALTER TABLE metaontoos_application.apps ENABLE ROW LEVEL SECURITY;
 ALTER TABLE metaontoos_application.apps FORCE ROW LEVEL SECURITY;
 IF NOT EXISTS(SELECT FROM pg_policies WHERE schemaname='metaontoos_application' AND tablename='apps' AND policyname='workspace_scope') THEN
  CREATE POLICY workspace_scope ON metaontoos_application.apps TO metaontoos_ontology_app USING(workspace_id=current_setting('metaontoos.workspace_id',true) AND EXISTS(SELECT FROM metaontoos_ontology.workspaces w WHERE w.id=workspace_id)) WITH CHECK(workspace_id=current_setting('metaontoos.workspace_id',true) AND EXISTS(SELECT FROM metaontoos_ontology.workspaces w WHERE w.id=workspace_id));
 END IF;
 REVOKE ALL ON metaontoos_application.apps FROM PUBLIC,metaontoos_ontology_app;
 GRANT SELECT,INSERT,UPDATE ON metaontoos_application.apps TO metaontoos_ontology_app;
END $$;
