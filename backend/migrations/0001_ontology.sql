CREATE SCHEMA IF NOT EXISTS metaontoos_ontology;
CREATE TABLE IF NOT EXISTS metaontoos_ontology.workspaces (
  id text PRIMARY KEY, operator_id text NOT NULL,
  revision bigint NOT NULL CHECK(revision >= 0 AND revision <= 9007199254740991),
  snapshot jsonb NOT NULL
);
CREATE TABLE IF NOT EXISTS metaontoos_ontology.drafts (
  workspace_id text NOT NULL REFERENCES metaontoos_ontology.workspaces(id), id text NOT NULL,
  revision bigint NOT NULL CHECK(revision >= 0 AND revision <= 9007199254740991),
  payload jsonb NOT NULL, completion_revision bigint, completion_result jsonb,
  PRIMARY KEY(workspace_id,id)
);
CREATE TABLE IF NOT EXISTS metaontoos_ontology.objects (
  workspace_id text NOT NULL REFERENCES metaontoos_ontology.workspaces(id), id text NOT NULL,
  key text NOT NULL CHECK(length(key)>0 AND key=btrim(key)), name text NOT NULL,
  parent_id text NOT NULL, identifier text NOT NULL, description text NOT NULL,
  definition jsonb NOT NULL,
  PRIMARY KEY(workspace_id,id), UNIQUE(workspace_id,key)
);
CREATE TABLE IF NOT EXISTS metaontoos_ontology.model_history (
  workspace_id text NOT NULL REFERENCES metaontoos_ontology.workspaces(id), revision bigint NOT NULL,
  snapshot jsonb NOT NULL, PRIMARY KEY(workspace_id,revision)
);
CREATE TABLE IF NOT EXISTS metaontoos_ontology.draft_history (
  workspace_id text NOT NULL REFERENCES metaontoos_ontology.workspaces(id), id text NOT NULL,
  revision bigint NOT NULL, payload jsonb NOT NULL, PRIMARY KEY(workspace_id,id,revision)
);
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['workspaces','drafts','objects','model_history','draft_history'] LOOP
    EXECUTE format('ALTER TABLE metaontoos_ontology.%I ENABLE ROW LEVEL SECURITY',t);
    EXECUTE format('ALTER TABLE metaontoos_ontology.%I FORCE ROW LEVEL SECURITY',t);
    IF NOT EXISTS(SELECT FROM pg_policies WHERE schemaname='metaontoos_ontology' AND tablename=t AND policyname='workspace_scope') THEN
      IF t='workspaces' THEN
        EXECUTE format('CREATE POLICY workspace_scope ON metaontoos_ontology.%I TO metaontoos_ontology_app USING (id=current_setting(''metaontoos.workspace_id'',true) AND operator_id=current_setting(''metaontoos.operator_id'',true)) WITH CHECK (id=current_setting(''metaontoos.workspace_id'',true) AND operator_id=current_setting(''metaontoos.operator_id'',true))',t);
      ELSE
        EXECUTE format('CREATE POLICY workspace_scope ON metaontoos_ontology.%I TO metaontoos_ontology_app USING (workspace_id=current_setting(''metaontoos.workspace_id'',true) AND EXISTS(SELECT FROM metaontoos_ontology.workspaces w WHERE w.id=workspace_id)) WITH CHECK (workspace_id=current_setting(''metaontoos.workspace_id'',true) AND EXISTS(SELECT FROM metaontoos_ontology.workspaces w WHERE w.id=workspace_id))',t);
      END IF;
    END IF;
  END LOOP;
END $$;
REVOKE ALL ON SCHEMA metaontoos_ontology FROM PUBLIC;
GRANT USAGE ON SCHEMA metaontoos_ontology TO metaontoos_ontology_app;
REVOKE ALL ON ALL TABLES IN SCHEMA metaontoos_ontology FROM metaontoos_ontology_app;
GRANT SELECT,INSERT,UPDATE ON metaontoos_ontology.workspaces,metaontoos_ontology.drafts TO metaontoos_ontology_app;
GRANT SELECT,INSERT,UPDATE,DELETE ON metaontoos_ontology.objects TO metaontoos_ontology_app;
GRANT SELECT,INSERT ON metaontoos_ontology.model_history,metaontoos_ontology.draft_history TO metaontoos_ontology_app;
