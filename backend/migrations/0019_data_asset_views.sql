-- Per-account recent views for the catalog's recent view.
CREATE TABLE IF NOT EXISTS metaontoos_data.asset_views (
  workspace_id text NOT NULL,
  principal_id text NOT NULL,
  dataset_id text NOT NULL,
  kind text NOT NULL CHECK(kind IN ('table','document')),
  sheet text NOT NULL CHECK(length(sheet)<=200),
  viewed_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(workspace_id,principal_id,dataset_id,kind,sheet),
  CHECK((kind='document' AND sheet='') OR (kind='table' AND length(sheet)>0))
);
ALTER TABLE metaontoos_data.asset_views ENABLE ROW LEVEL SECURITY;
ALTER TABLE metaontoos_data.asset_views FORCE ROW LEVEL SECURITY;
DO $$ BEGIN
  IF NOT EXISTS(SELECT FROM pg_policies WHERE schemaname='metaontoos_data' AND tablename='asset_views' AND policyname='workspace_scope') THEN
    CREATE POLICY workspace_scope ON metaontoos_data.asset_views TO metaontoos_ontology_app
      USING(workspace_id=current_setting('metaontoos.workspace_id',true) AND EXISTS(SELECT FROM metaontoos_ontology.workspaces w WHERE w.id=workspace_id))
      WITH CHECK(workspace_id=current_setting('metaontoos.workspace_id',true) AND EXISTS(SELECT FROM metaontoos_ontology.workspaces w WHERE w.id=workspace_id));
  END IF;
END $$;
REVOKE ALL ON metaontoos_data.asset_views FROM PUBLIC, metaontoos_ontology_app;
GRANT SELECT,INSERT,UPDATE,DELETE ON metaontoos_data.asset_views TO metaontoos_ontology_app;
