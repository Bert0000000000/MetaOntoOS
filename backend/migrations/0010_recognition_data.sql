-- One immutable parsed dataset per file content and parsing selection in a workspace.
CREATE TABLE IF NOT EXISTS metaontoos_ontology.recognition_data_sets (
  workspace_id text NOT NULL REFERENCES metaontoos_ontology.workspaces(id) ON DELETE CASCADE,
  id text NOT NULL CHECK (id ~ '^[a-f0-9]{64}$'),
  sha256 text NOT NULL CHECK (sha256 ~ '^[a-f0-9]{64}$'),
  metadata jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (workspace_id,id)
);
CREATE TABLE IF NOT EXISTS metaontoos_ontology.recognition_data_rows (
  workspace_id text NOT NULL, dataset_id text NOT NULL, sheet text NOT NULL,
  row_index integer NOT NULL CHECK (row_index>0), original_row integer NOT NULL CHECK (original_row>0),
  values jsonb NOT NULL CHECK (jsonb_typeof(values)='array'),
  PRIMARY KEY (workspace_id,dataset_id,sheet,row_index),
  FOREIGN KEY (workspace_id,dataset_id) REFERENCES metaontoos_ontology.recognition_data_sets(workspace_id,id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS metaontoos_ontology.recognition_data_aliases (
  workspace_id text NOT NULL, id text NOT NULL, dataset_id text NOT NULL,
  PRIMARY KEY (workspace_id,id),
  FOREIGN KEY (workspace_id,dataset_id) REFERENCES metaontoos_ontology.recognition_data_sets(workspace_id,id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS recognition_data_content ON metaontoos_ontology.recognition_data_sets(workspace_id,sha256);
DO $$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['recognition_data_sets','recognition_data_rows','recognition_data_aliases'] LOOP
    EXECUTE format('ALTER TABLE metaontoos_ontology.%I ENABLE ROW LEVEL SECURITY',t);
    EXECUTE format('ALTER TABLE metaontoos_ontology.%I FORCE ROW LEVEL SECURITY',t);
    IF NOT EXISTS(SELECT FROM pg_policies WHERE schemaname='metaontoos_ontology' AND tablename=t AND policyname='workspace_scope') THEN
      EXECUTE format('CREATE POLICY workspace_scope ON metaontoos_ontology.%I TO metaontoos_ontology_app USING (workspace_id=current_setting(''metaontoos.workspace_id'',true) AND EXISTS(SELECT FROM metaontoos_ontology.workspaces w WHERE w.id=workspace_id)) WITH CHECK (workspace_id=current_setting(''metaontoos.workspace_id'',true) AND EXISTS(SELECT FROM metaontoos_ontology.workspaces w WHERE w.id=workspace_id))',t);
    END IF;
  END LOOP;
END $$;
REVOKE ALL ON metaontoos_ontology.recognition_data_sets,metaontoos_ontology.recognition_data_rows,metaontoos_ontology.recognition_data_aliases FROM PUBLIC,metaontoos_ontology_app;
GRANT SELECT,INSERT ON metaontoos_ontology.recognition_data_sets,metaontoos_ontology.recognition_data_rows,metaontoos_ontology.recognition_data_aliases TO metaontoos_ontology_app;
