CREATE TABLE IF NOT EXISTS metaontoos_ai.versions (
 workspace_id text NOT NULL,resource_id uuid NOT NULL,version bigint NOT NULL CHECK(version BETWEEN 1 AND 9007199254740991),
 name text NOT NULL,config jsonb NOT NULL,at text NOT NULL,actor_id text NOT NULL,
 PRIMARY KEY(workspace_id,resource_id,version),FOREIGN KEY(workspace_id,resource_id) REFERENCES metaontoos_ai.resources(workspace_id,id)
);
ALTER TABLE metaontoos_ai.versions ENABLE ROW LEVEL SECURITY;
ALTER TABLE metaontoos_ai.versions FORCE ROW LEVEL SECURITY;
DO $$ BEGIN
 IF NOT EXISTS(SELECT FROM pg_policies WHERE schemaname='metaontoos_ai' AND tablename='versions' AND policyname='workspace_scope') THEN
  CREATE POLICY workspace_scope ON metaontoos_ai.versions TO metaontoos_ontology_app USING (workspace_id=current_setting('metaontoos.workspace_id',true) AND EXISTS(SELECT FROM metaontoos_shared.workspaces w WHERE w.id=workspace_id AND w.operator_id=current_setting('metaontoos.operator_id',true))) WITH CHECK (workspace_id=current_setting('metaontoos.workspace_id',true) AND EXISTS(SELECT FROM metaontoos_shared.workspaces w WHERE w.id=workspace_id AND w.operator_id=current_setting('metaontoos.operator_id',true)));
 END IF;
END $$;
REVOKE ALL ON metaontoos_ai.versions FROM PUBLIC,metaontoos_ontology_app;
GRANT SELECT,INSERT ON metaontoos_ai.versions TO metaontoos_ontology_app;
