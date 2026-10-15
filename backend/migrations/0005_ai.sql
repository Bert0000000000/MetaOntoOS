CREATE SCHEMA IF NOT EXISTS metaontoos_ai;
CREATE TABLE IF NOT EXISTS metaontoos_ai.resources (
 workspace_id text NOT NULL REFERENCES metaontoos_shared.workspaces(id), id uuid NOT NULL,
 key text NOT NULL CHECK(key ~ '^[A-Za-z][A-Za-z0-9_-]{0,79}$'), kind text NOT NULL CHECK(kind='method'), name text NOT NULL CHECK(length(name) BETWEEN 1 AND 100),
 revision bigint NOT NULL CHECK(revision BETWEEN 0 AND 9007199254740991), status text NOT NULL CHECK(status IN ('active','disabled')), published_version bigint CHECK(published_version>0),
 draft jsonb NOT NULL, created_at text NOT NULL, updated_at text NOT NULL, created_by text NOT NULL, updated_by text NOT NULL,
 PRIMARY KEY(workspace_id,id), UNIQUE(workspace_id,key)
);
CREATE TABLE IF NOT EXISTS metaontoos_ai.changes (
 workspace_id text NOT NULL, resource_id uuid NOT NULL, revision bigint NOT NULL, at text NOT NULL, actor_id text NOT NULL, action text NOT NULL, snapshot jsonb NOT NULL,
 PRIMARY KEY(workspace_id,resource_id,revision), FOREIGN KEY(workspace_id,resource_id) REFERENCES metaontoos_ai.resources(workspace_id,id)
);
DO $$ DECLARE t text; BEGIN
 FOREACH t IN ARRAY ARRAY['resources','changes'] LOOP
  EXECUTE format('ALTER TABLE metaontoos_ai.%I ENABLE ROW LEVEL SECURITY',t);
  EXECUTE format('ALTER TABLE metaontoos_ai.%I FORCE ROW LEVEL SECURITY',t);
  IF NOT EXISTS(SELECT FROM pg_policies WHERE schemaname='metaontoos_ai' AND tablename=t AND policyname='workspace_scope') THEN
   EXECUTE format('CREATE POLICY workspace_scope ON metaontoos_ai.%I TO metaontoos_ontology_app USING (workspace_id=current_setting(''metaontoos.workspace_id'',true) AND EXISTS(SELECT FROM metaontoos_shared.workspaces w WHERE w.id=workspace_id AND w.operator_id=current_setting(''metaontoos.operator_id'',true))) WITH CHECK (workspace_id=current_setting(''metaontoos.workspace_id'',true) AND EXISTS(SELECT FROM metaontoos_shared.workspaces w WHERE w.id=workspace_id AND w.operator_id=current_setting(''metaontoos.operator_id'',true)))',t);
  END IF;
 END LOOP;
END $$;
REVOKE ALL ON SCHEMA metaontoos_ai FROM PUBLIC;
GRANT USAGE ON SCHEMA metaontoos_ai TO metaontoos_ontology_app;
REVOKE ALL ON ALL TABLES IN SCHEMA metaontoos_ai FROM PUBLIC,metaontoos_ontology_app;
GRANT SELECT,INSERT,UPDATE ON metaontoos_ai.resources TO metaontoos_ontology_app;
GRANT SELECT,INSERT ON metaontoos_ai.changes TO metaontoos_ontology_app;
