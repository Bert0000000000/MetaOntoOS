-- Add durable, bounded call records. Existing resources, versions, vault and accounts are untouched.
CREATE TABLE IF NOT EXISTS metaontoos_ai.model_calls (
 workspace_id text NOT NULL, id uuid NOT NULL, resource_id uuid NOT NULL, actor_id text NOT NULL,
 idempotency_key text NOT NULL CHECK(length(idempotency_key) BETWEEN 8 AND 100), fingerprint text NOT NULL,
 worker_id uuid NOT NULL, created_at text NOT NULL, record jsonb NOT NULL CHECK(octet_length(record::text)<=1048576),
 PRIMARY KEY(workspace_id,id), UNIQUE(workspace_id,actor_id,idempotency_key),
 FOREIGN KEY(workspace_id,resource_id) REFERENCES metaontoos_ai.resources(workspace_id,id)
);
CREATE INDEX IF NOT EXISTS model_calls_resource_created ON metaontoos_ai.model_calls(workspace_id,resource_id,created_at,id);
ALTER TABLE metaontoos_ai.model_calls ENABLE ROW LEVEL SECURITY;
ALTER TABLE metaontoos_ai.model_calls FORCE ROW LEVEL SECURITY;
DO $$ BEGIN
 IF NOT EXISTS(SELECT FROM pg_policies WHERE schemaname='metaontoos_ai' AND tablename='model_calls' AND policyname='workspace_scope') THEN
  CREATE POLICY workspace_scope ON metaontoos_ai.model_calls TO metaontoos_ontology_app
   USING(workspace_id=current_setting('metaontoos.workspace_id',true) AND EXISTS(SELECT FROM metaontoos_shared.workspaces w WHERE w.id=workspace_id AND w.operator_id=current_setting('metaontoos.operator_id',true)))
   WITH CHECK(workspace_id=current_setting('metaontoos.workspace_id',true) AND EXISTS(SELECT FROM metaontoos_shared.workspaces w WHERE w.id=workspace_id AND w.operator_id=current_setting('metaontoos.operator_id',true)));
 END IF;
END $$;
REVOKE ALL ON metaontoos_ai.model_calls FROM PUBLIC,metaontoos_ontology_app;
GRANT SELECT,INSERT,UPDATE ON metaontoos_ai.model_calls TO metaontoos_ontology_app;
