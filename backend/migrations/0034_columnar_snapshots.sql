-- Immutable columnar fact snapshots in object storage.
--
-- Large immutable fact sets are exported from an existing asset as Parquet, content-addressed in
-- object storage. The table only holds the manifest: source, digest, storage key, row count and
-- column layout. Rows stay in the object store and can be re-read without the source database.
--
-- Rollback: drop the table (DROP TABLE metaontoos_data.columnar_snapshots). Parquet objects are
-- content-addressed and can be removed by bucket lifecycle once no manifest references them.
CREATE TABLE IF NOT EXISTS metaontoos_data.columnar_snapshots (
  workspace_id text NOT NULL REFERENCES metaontoos_ontology.workspaces(id) ON DELETE CASCADE,
  id uuid NOT NULL,
  source_kind text NOT NULL CHECK(source_kind IN ('asset')),
  source_id text NOT NULL CHECK(length(source_id) BETWEEN 1 AND 1500),
  sha256 text NOT NULL CHECK(sha256 ~ '^[a-f0-9]{64}$'),
  storage_key text NOT NULL CHECK(length(storage_key) BETWEEN 1 AND 500),
  row_count integer NOT NULL CHECK(row_count >= 0),
  columns jsonb NOT NULL CHECK(jsonb_typeof(columns) = 'array'),
  format text NOT NULL CHECK(format = 'parquet'),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(workspace_id, id)
);
CREATE INDEX IF NOT EXISTS columnar_snapshots_recent ON metaontoos_data.columnar_snapshots(workspace_id, created_at DESC, id);
ALTER TABLE metaontoos_data.columnar_snapshots ENABLE ROW LEVEL SECURITY;
ALTER TABLE metaontoos_data.columnar_snapshots FORCE ROW LEVEL SECURITY;
DO $$ BEGIN
  IF NOT EXISTS(SELECT FROM pg_policies WHERE schemaname='metaontoos_data' AND tablename='columnar_snapshots' AND policyname='workspace_scope') THEN
    CREATE POLICY workspace_scope ON metaontoos_data.columnar_snapshots TO metaontoos_ontology_app
      USING(workspace_id = current_setting('metaontoos.workspace_id', true))
      WITH CHECK(workspace_id = current_setting('metaontoos.workspace_id', true));
  END IF;
END $$;
REVOKE ALL ON metaontoos_data.columnar_snapshots FROM PUBLIC, metaontoos_ontology_app;
GRANT SELECT, INSERT ON metaontoos_data.columnar_snapshots TO metaontoos_ontology_app;
