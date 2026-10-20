-- Platform values only; identity is a lossless typed tuple. No FK to the rebuildable object projection.
CREATE TABLE IF NOT EXISTS metaontoos_data.object_state (
 workspace_id text NOT NULL REFERENCES metaontoos_ontology.workspaces(id),
 object_id text NOT NULL CHECK(length(object_id) BETWEEN 1 AND 200),
 identity_schema_fingerprint text NOT NULL CHECK(identity_schema_fingerprint ~ '^[a-f0-9]{64}$'),
 business_identity_key text NOT NULL CHECK(length(business_identity_key)>0),
 platform_schema_fingerprint text NOT NULL CHECK(platform_schema_fingerprint ~ '^[a-f0-9]{64}$'),
 platform_values jsonb NOT NULL CHECK(jsonb_typeof(platform_values)='object'),
 revision bigint NOT NULL CHECK(revision BETWEEN 1 AND 9007199254740991),
 updated_by text NOT NULL CHECK(length(updated_by)>0),
 updated_at timestamptz NOT NULL DEFAULT now(),
 execution_id uuid NOT NULL,
 object_version text NOT NULL,
 PRIMARY KEY(workspace_id,object_id,identity_schema_fingerprint,business_identity_key)
);
-- Fixed byte budgets keep every composite btree entry below the PostgreSQL index tuple limit.
-- Named additive guards also cover reapplying this migration to a prepared local table.
DO $$ BEGIN
 IF NOT EXISTS(SELECT FROM pg_constraint WHERE conrelid='metaontoos_data.object_state'::regclass AND conname='object_state_key_bytes') THEN
  ALTER TABLE metaontoos_data.object_state ADD CONSTRAINT object_state_key_bytes CHECK(octet_length(business_identity_key)<=1024);
 END IF;
 IF NOT EXISTS(SELECT FROM pg_constraint WHERE conrelid='metaontoos_data.object_state'::regclass AND conname='object_state_scope_bytes') THEN
  ALTER TABLE metaontoos_data.object_state ADD CONSTRAINT object_state_scope_bytes CHECK(octet_length(workspace_id)<=200 AND octet_length(object_id)<=200);
 END IF;
END $$;
ALTER TABLE metaontoos_data.object_state ENABLE ROW LEVEL SECURITY;
ALTER TABLE metaontoos_data.object_state FORCE ROW LEVEL SECURITY;
DO $$ BEGIN
 IF NOT EXISTS(SELECT FROM pg_policies WHERE schemaname='metaontoos_data' AND tablename='object_state' AND policyname='workspace_scope') THEN
  CREATE POLICY workspace_scope ON metaontoos_data.object_state TO metaontoos_ontology_app
   USING(workspace_id=current_setting('metaontoos.workspace_id',true) AND EXISTS(SELECT FROM metaontoos_ontology.workspaces w WHERE w.id=workspace_id))
   WITH CHECK(workspace_id=current_setting('metaontoos.workspace_id',true) AND EXISTS(SELECT FROM metaontoos_ontology.workspaces w WHERE w.id=workspace_id));
 END IF;
END $$;
REVOKE ALL ON metaontoos_data.object_state FROM PUBLIC,metaontoos_ontology_app;
GRANT SELECT,INSERT,UPDATE ON metaontoos_data.object_state TO metaontoos_ontology_app;
