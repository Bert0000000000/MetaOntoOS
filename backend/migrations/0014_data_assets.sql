-- Mutable asset settings only. Existing immutable datasets and row identities stay in place.
CREATE SCHEMA IF NOT EXISTS metaontoos_data;
CREATE TABLE IF NOT EXISTS metaontoos_data.asset_settings (
  workspace_id text NOT NULL,
  dataset_id text NOT NULL,
  kind text NOT NULL CHECK(kind IN ('table','document')),
  sheet text NOT NULL CHECK(length(sheet)<=200),
  name text NOT NULL CHECK(length(name) BETWEEN 1 AND 120 AND name=btrim(name)),
  description text NOT NULL CHECK(length(description)<=2000),
  status text NOT NULL CHECK(status IN ('active','disabled')),
  revision bigint NOT NULL CHECK(revision BETWEEN 1 AND 9007199254740991),
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by text NOT NULL,
  PRIMARY KEY(workspace_id,dataset_id,kind,sheet),
  FOREIGN KEY(workspace_id,dataset_id) REFERENCES metaontoos_ontology.recognition_data_sets(workspace_id,id),
  CHECK((kind='document' AND sheet='') OR (kind='table' AND length(sheet)>0))
);
ALTER TABLE metaontoos_data.asset_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE metaontoos_data.asset_settings FORCE ROW LEVEL SECURITY;
DO $$ BEGIN
  IF NOT EXISTS(SELECT FROM pg_policies WHERE schemaname='metaontoos_data' AND tablename='asset_settings' AND policyname='workspace_scope') THEN
    CREATE POLICY workspace_scope ON metaontoos_data.asset_settings TO metaontoos_ontology_app
      USING(workspace_id=current_setting('metaontoos.workspace_id',true) AND EXISTS(SELECT FROM metaontoos_ontology.workspaces w WHERE w.id=workspace_id))
      WITH CHECK(workspace_id=current_setting('metaontoos.workspace_id',true) AND EXISTS(SELECT FROM metaontoos_ontology.workspaces w WHERE w.id=workspace_id));
  END IF;
END $$;
REVOKE ALL ON SCHEMA metaontoos_data FROM PUBLIC;
GRANT USAGE ON SCHEMA metaontoos_data TO metaontoos_ontology_app;
REVOKE ALL ON metaontoos_data.asset_settings FROM PUBLIC,metaontoos_ontology_app;
GRANT SELECT,INSERT,UPDATE ON metaontoos_data.asset_settings TO metaontoos_ontology_app;
