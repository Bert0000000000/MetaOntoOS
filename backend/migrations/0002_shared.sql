CREATE SCHEMA IF NOT EXISTS metaontoos_shared;
CREATE TABLE IF NOT EXISTS metaontoos_shared.workspaces (
  id text PRIMARY KEY, operator_id text NOT NULL,
  revision bigint NOT NULL CHECK(revision>=0 AND revision<=9007199254740991), state jsonb NOT NULL
);
CREATE TABLE IF NOT EXISTS metaontoos_shared.history (
  workspace_id text NOT NULL REFERENCES metaontoos_shared.workspaces(id), revision bigint NOT NULL,
  at text NOT NULL, actor_id text NOT NULL, action text NOT NULL, target_id text NOT NULL, snapshot jsonb NOT NULL,
  PRIMARY KEY(workspace_id,revision)
);
CREATE TABLE IF NOT EXISTS metaontoos_shared.secrets (
  workspace_id text NOT NULL REFERENCES metaontoos_shared.workspaces(id), id text NOT NULL,
  version bigint NOT NULL CHECK(version>0), envelope text NOT NULL, PRIMARY KEY(workspace_id,id,version)
);
ALTER TABLE metaontoos_shared.workspaces
  ADD COLUMN IF NOT EXISTS dsh_version jsonb;
DO $$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['workspaces','history','secrets'] LOOP
    EXECUTE format('ALTER TABLE metaontoos_shared.%I ENABLE ROW LEVEL SECURITY',t);
    EXECUTE format('ALTER TABLE metaontoos_shared.%I FORCE ROW LEVEL SECURITY',t);
    IF NOT EXISTS(SELECT FROM pg_policies WHERE schemaname='metaontoos_shared' AND tablename=t AND policyname='workspace_scope') THEN
      IF t='workspaces' THEN
        EXECUTE format('CREATE POLICY workspace_scope ON metaontoos_shared.%I TO metaontoos_ontology_app USING (id=current_setting(''metaontoos.workspace_id'',true) AND operator_id=current_setting(''metaontoos.operator_id'',true)) WITH CHECK (id=current_setting(''metaontoos.workspace_id'',true) AND operator_id=current_setting(''metaontoos.operator_id'',true))',t);
      ELSE
        EXECUTE format('CREATE POLICY workspace_scope ON metaontoos_shared.%I TO metaontoos_ontology_app USING (workspace_id=current_setting(''metaontoos.workspace_id'',true) AND EXISTS(SELECT FROM metaontoos_shared.workspaces w WHERE w.id=workspace_id)) WITH CHECK (workspace_id=current_setting(''metaontoos.workspace_id'',true) AND EXISTS(SELECT FROM metaontoos_shared.workspaces w WHERE w.id=workspace_id))',t);
      END IF;
    END IF;
  END LOOP;
END $$;
REVOKE ALL ON SCHEMA metaontoos_shared FROM PUBLIC;
GRANT USAGE ON SCHEMA metaontoos_shared TO metaontoos_ontology_app;
REVOKE ALL ON ALL TABLES IN SCHEMA metaontoos_shared FROM PUBLIC,metaontoos_ontology_app;
GRANT SELECT,INSERT,UPDATE ON metaontoos_shared.workspaces TO metaontoos_ontology_app;
GRANT SELECT,INSERT ON metaontoos_shared.history,metaontoos_shared.secrets TO metaontoos_ontology_app;
