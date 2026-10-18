-- Platform-side instance and relation indexes derived from immutable parsed rows.
CREATE TABLE IF NOT EXISTS metaontoos_ontology.recognition_index_builds (
  workspace_id text NOT NULL REFERENCES metaontoos_ontology.workspaces(id) ON DELETE CASCADE,
  id text NOT NULL,
  task_id text NOT NULL,
  relation_id text NOT NULL,
  binding jsonb NOT NULL,
  dataset_ids jsonb NOT NULL CHECK(jsonb_typeof(dataset_ids)='array'),
  generation integer NOT NULL CHECK(generation>0),
  status text NOT NULL CHECK(status IN ('ready','partial','failed')),
  counts jsonb NOT NULL,
  error jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(workspace_id,id),
  FOREIGN KEY(workspace_id,task_id) REFERENCES metaontoos_ontology.recognition_tasks(workspace_id,id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS metaontoos_ontology.recognition_object_instances (
  workspace_id text NOT NULL,
  build_id text NOT NULL,
  dataset_id text NOT NULL,
  object_id text NOT NULL,
  sheet text NOT NULL,
  row_index integer NOT NULL CHECK(row_index>0),
  original_row integer NOT NULL CHECK(original_row>0),
  key_hash text NOT NULL CHECK(length(key_hash)=64),
  key_text text NOT NULL,
  values jsonb NOT NULL CHECK(jsonb_typeof(values)='array'),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(workspace_id,build_id,dataset_id,object_id,sheet,row_index),
  FOREIGN KEY(workspace_id,build_id) REFERENCES metaontoos_ontology.recognition_index_builds(workspace_id,id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS metaontoos_ontology.recognition_instance_links (
  workspace_id text NOT NULL,
  build_id text NOT NULL,
  relation_id text NOT NULL,
  from_object_id text NOT NULL,
  to_object_id text NOT NULL,
  from_key_hash text NOT NULL CHECK(length(from_key_hash)=64),
  to_key_hash text NOT NULL CHECK(length(to_key_hash)=64),
  from_row integer NOT NULL CHECK(from_row>0),
  to_row integer NOT NULL CHECK(to_row>0),
  status text NOT NULL CHECK(status IN ('matched')),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(workspace_id,build_id,relation_id,from_key_hash,to_key_hash,from_row,to_row),
  FOREIGN KEY(workspace_id,build_id) REFERENCES metaontoos_ontology.recognition_index_builds(workspace_id,id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS recognition_index_builds_relation ON metaontoos_ontology.recognition_index_builds(workspace_id,relation_id,generation);
CREATE INDEX IF NOT EXISTS recognition_object_instances_key ON metaontoos_ontology.recognition_object_instances(workspace_id,dataset_id,object_id,key_hash);
CREATE INDEX IF NOT EXISTS recognition_instance_links_from ON metaontoos_ontology.recognition_instance_links(workspace_id,relation_id,from_key_hash);
CREATE INDEX IF NOT EXISTS recognition_instance_links_to ON metaontoos_ontology.recognition_instance_links(workspace_id,relation_id,to_key_hash);
DO $$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['recognition_index_builds','recognition_object_instances','recognition_instance_links'] LOOP
    EXECUTE format('ALTER TABLE metaontoos_ontology.%I ENABLE ROW LEVEL SECURITY',t);
    EXECUTE format('ALTER TABLE metaontoos_ontology.%I FORCE ROW LEVEL SECURITY',t);
    IF NOT EXISTS(SELECT FROM pg_policies WHERE schemaname='metaontoos_ontology' AND tablename=t AND policyname='workspace_scope') THEN
      EXECUTE format('CREATE POLICY workspace_scope ON metaontoos_ontology.%I TO metaontoos_ontology_app USING (workspace_id=current_setting(''metaontoos.workspace_id'',true) AND EXISTS(SELECT FROM metaontoos_ontology.workspaces w WHERE w.id=workspace_id)) WITH CHECK (workspace_id=current_setting(''metaontoos.workspace_id'',true) AND EXISTS(SELECT FROM metaontoos_ontology.workspaces w WHERE w.id=workspace_id))',t);
    END IF;
  END LOOP;
END $$;
REVOKE ALL ON metaontoos_ontology.recognition_index_builds,metaontoos_ontology.recognition_object_instances,metaontoos_ontology.recognition_instance_links FROM PUBLIC,metaontoos_ontology_app;
GRANT SELECT,INSERT ON metaontoos_ontology.recognition_index_builds,metaontoos_ontology.recognition_object_instances,metaontoos_ontology.recognition_instance_links TO metaontoos_ontology_app;
