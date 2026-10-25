CREATE TABLE IF NOT EXISTS metaontoos_data.mapping_runs (
 workspace_id text NOT NULL REFERENCES metaontoos_ontology.workspaces(id),
 id uuid NOT NULL, actor_id text NOT NULL, fingerprint text NOT NULL,
 revision bigint NOT NULL DEFAULT 0 CHECK(revision>=0),
 status text NOT NULL CHECK(status IN('blocked','ready','committed','rejected','conflict','unknown','not_committed')),
 input jsonb NOT NULL CHECK(jsonb_typeof(input)='object'), outcome jsonb,
 created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(workspace_id,id)
);
CREATE INDEX IF NOT EXISTS mapping_recent_runs ON metaontoos_data.mapping_runs(workspace_id,created_at DESC,id);
ALTER TABLE metaontoos_data.mapping_runs ENABLE ROW LEVEL SECURITY;
ALTER TABLE metaontoos_data.mapping_runs FORCE ROW LEVEL SECURITY;
DO $$ BEGIN
 IF NOT EXISTS(SELECT FROM pg_policies WHERE schemaname='metaontoos_data' AND tablename='mapping_runs' AND policyname='workspace_scope') THEN
 CREATE POLICY workspace_scope ON metaontoos_data.mapping_runs TO metaontoos_ontology_app
 USING(workspace_id=current_setting('metaontoos.workspace_id',true) AND EXISTS(SELECT FROM metaontoos_ontology.workspaces w WHERE w.id=workspace_id))
 WITH CHECK(workspace_id=current_setting('metaontoos.workspace_id',true) AND EXISTS(SELECT FROM metaontoos_ontology.workspaces w WHERE w.id=workspace_id));
 END IF;
END $$;
REVOKE ALL ON metaontoos_data.mapping_runs FROM PUBLIC,metaontoos_ontology_app;
GRANT SELECT,INSERT ON metaontoos_data.mapping_runs TO metaontoos_ontology_app;
GRANT UPDATE(revision,status,outcome,updated_at) ON metaontoos_data.mapping_runs TO metaontoos_ontology_app;
