-- Asset metadata, per-account favorites and explicit file version links.
ALTER TABLE metaontoos_data.asset_settings
  ADD COLUMN IF NOT EXISTS category text NOT NULL DEFAULT '';
DO $$ BEGIN
  IF NOT EXISTS(SELECT FROM pg_constraint WHERE conname='asset_settings_category_length') THEN
    ALTER TABLE metaontoos_data.asset_settings ADD CONSTRAINT asset_settings_category_length CHECK(length(category)<=60);
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS metaontoos_data.asset_favorites (
  workspace_id text NOT NULL,
  principal_id text NOT NULL,
  dataset_id text NOT NULL,
  kind text NOT NULL CHECK(kind IN ('table','document')),
  sheet text NOT NULL CHECK(length(sheet)<=200),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(workspace_id,principal_id,dataset_id,kind,sheet),
  CHECK((kind='document' AND sheet='') OR (kind='table' AND length(sheet)>0))
);
ALTER TABLE metaontoos_data.asset_favorites ENABLE ROW LEVEL SECURITY;
ALTER TABLE metaontoos_data.asset_favorites FORCE ROW LEVEL SECURITY;
DO $$ BEGIN
  IF NOT EXISTS(SELECT FROM pg_policies WHERE schemaname='metaontoos_data' AND tablename='asset_favorites' AND policyname='workspace_scope') THEN
    CREATE POLICY workspace_scope ON metaontoos_data.asset_favorites TO metaontoos_ontology_app
      USING(workspace_id=current_setting('metaontoos.workspace_id',true) AND EXISTS(SELECT FROM metaontoos_ontology.workspaces w WHERE w.id=workspace_id))
      WITH CHECK(workspace_id=current_setting('metaontoos.workspace_id',true) AND EXISTS(SELECT FROM metaontoos_ontology.workspaces w WHERE w.id=workspace_id));
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS metaontoos_data.asset_versions (
  workspace_id text NOT NULL,
  asset_id text NOT NULL CHECK(length(asset_id)<=1500),
  previous_asset_id text NOT NULL CHECK(length(previous_asset_id)<=1500),
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by text NOT NULL,
  PRIMARY KEY(workspace_id,asset_id),
  CHECK(asset_id<>previous_asset_id)
);
ALTER TABLE metaontoos_data.asset_versions ENABLE ROW LEVEL SECURITY;
ALTER TABLE metaontoos_data.asset_versions FORCE ROW LEVEL SECURITY;
DO $$ BEGIN
  IF NOT EXISTS(SELECT FROM pg_policies WHERE schemaname='metaontoos_data' AND tablename='asset_versions' AND policyname='workspace_scope') THEN
    CREATE POLICY workspace_scope ON metaontoos_data.asset_versions TO metaontoos_ontology_app
      USING(workspace_id=current_setting('metaontoos.workspace_id',true) AND EXISTS(SELECT FROM metaontoos_ontology.workspaces w WHERE w.id=workspace_id))
      WITH CHECK(workspace_id=current_setting('metaontoos.workspace_id',true) AND EXISTS(SELECT FROM metaontoos_ontology.workspaces w WHERE w.id=workspace_id));
  END IF;
END $$;

REVOKE ALL ON metaontoos_data.asset_favorites, metaontoos_data.asset_versions FROM PUBLIC, metaontoos_ontology_app;
GRANT SELECT,INSERT,DELETE ON metaontoos_data.asset_favorites TO metaontoos_ontology_app;
GRANT SELECT,INSERT ON metaontoos_data.asset_versions TO metaontoos_ontology_app;
