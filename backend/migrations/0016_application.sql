CREATE SCHEMA IF NOT EXISTS metaontoos_application;
REVOKE ALL ON SCHEMA metaontoos_application FROM PUBLIC;
GRANT USAGE ON SCHEMA metaontoos_application TO metaontoos_ontology_app;
CREATE TABLE IF NOT EXISTS metaontoos_application.proposals (
 workspace_id text NOT NULL REFERENCES metaontoos_ontology.workspaces(id),
 id uuid NOT NULL,
 record jsonb NOT NULL CHECK(jsonb_typeof(record)='object'),
 PRIMARY KEY(workspace_id,id)
);
CREATE TABLE IF NOT EXISTS metaontoos_application.receipts (
 workspace_id text NOT NULL REFERENCES metaontoos_ontology.workspaces(id),
 account_id uuid NOT NULL,
 idempotency_key text NOT NULL CHECK(length(idempotency_key) BETWEEN 1 AND 160),
 fingerprint text NOT NULL CHECK(fingerprint ~ '^[a-f0-9]{64}$'),
 proposal_id uuid NOT NULL,
 record jsonb NOT NULL CHECK(jsonb_typeof(record)='object'),
 PRIMARY KEY(workspace_id,account_id,idempotency_key),
 FOREIGN KEY(workspace_id,proposal_id) REFERENCES metaontoos_application.proposals(workspace_id,id)
);
CREATE TABLE IF NOT EXISTS metaontoos_application.audit (
 workspace_id text NOT NULL,
 id uuid NOT NULL,
 proposal_id uuid NOT NULL,
 record jsonb NOT NULL CHECK(jsonb_typeof(record)='object'),
 PRIMARY KEY(workspace_id,id),
 FOREIGN KEY(workspace_id,proposal_id) REFERENCES metaontoos_application.proposals(workspace_id,id)
);
DO $$ DECLARE t text; BEGIN
 FOREACH t IN ARRAY ARRAY['proposals','receipts','audit'] LOOP
  EXECUTE format('ALTER TABLE metaontoos_application.%I ENABLE ROW LEVEL SECURITY',t);
  EXECUTE format('ALTER TABLE metaontoos_application.%I FORCE ROW LEVEL SECURITY',t);
  IF NOT EXISTS(SELECT FROM pg_policies WHERE schemaname='metaontoos_application' AND tablename=t AND policyname='workspace_scope') THEN
   EXECUTE format('CREATE POLICY workspace_scope ON metaontoos_application.%I TO metaontoos_ontology_app USING(workspace_id=current_setting(''metaontoos.workspace_id'',true) AND EXISTS(SELECT FROM metaontoos_ontology.workspaces w WHERE w.id=workspace_id)) WITH CHECK(workspace_id=current_setting(''metaontoos.workspace_id'',true) AND EXISTS(SELECT FROM metaontoos_ontology.workspaces w WHERE w.id=workspace_id))',t);
  END IF;
  EXECUTE format('REVOKE ALL ON metaontoos_application.%I FROM PUBLIC,metaontoos_ontology_app',t);
  EXECUTE format('GRANT SELECT,INSERT ON metaontoos_application.%I TO metaontoos_ontology_app',t);
 END LOOP;
END $$;
GRANT UPDATE ON metaontoos_application.proposals TO metaontoos_ontology_app;
