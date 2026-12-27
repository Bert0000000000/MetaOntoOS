-- Application published versions: immutable published snapshots (R4). Add-only and idempotent.
-- Rollback: DROP TABLE IF EXISTS metaontoos_application.versions;
-- Manual, after all writers stop; then remove 0048_application_versions.sql from backend/migrations/manifest.json.
-- The application role may only SELECT and INSERT: a published version can never be rewritten or deleted
-- by the runtime role. Retention/cleanup is an operator action, not an application capability.
CREATE TABLE IF NOT EXISTS metaontoos_application.versions (
 workspace_id text NOT NULL REFERENCES metaontoos_ontology.workspaces(id),
 app_id uuid NOT NULL,
 version integer NOT NULL CHECK(version > 0),
 record jsonb NOT NULL CHECK(jsonb_typeof(record)='object'),
 PRIMARY KEY(workspace_id,app_id,version),
 FOREIGN KEY(workspace_id,app_id) REFERENCES metaontoos_application.apps(workspace_id,id)
);
DO $$ BEGIN
 ALTER TABLE metaontoos_application.versions ENABLE ROW LEVEL SECURITY;
 ALTER TABLE metaontoos_application.versions FORCE ROW LEVEL SECURITY;
 IF NOT EXISTS(SELECT FROM pg_policies WHERE schemaname='metaontoos_application' AND tablename='versions' AND policyname='workspace_scope') THEN
  CREATE POLICY workspace_scope ON metaontoos_application.versions TO metaontoos_ontology_app USING(workspace_id=current_setting('metaontoos.workspace_id',true) AND EXISTS(SELECT FROM metaontoos_ontology.workspaces w WHERE w.id=workspace_id)) WITH CHECK(workspace_id=current_setting('metaontoos.workspace_id',true) AND EXISTS(SELECT FROM metaontoos_ontology.workspaces w WHERE w.id=workspace_id));
 END IF;
 REVOKE ALL ON metaontoos_application.versions FROM PUBLIC,metaontoos_ontology_app;
 GRANT SELECT,INSERT ON metaontoos_application.versions TO metaontoos_ontology_app;
END $$;
