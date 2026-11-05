-- Saved compute definitions and their bounded execution receipts.
--
-- A definition is a declarative query/join over existing assets or integration datasets. It stores
-- no rows: the definition JSON is validated and compiled at run time, and the only caller-supplied
-- text is a name, a request id and column identifiers that must resolve against the current source
-- structure. Each run records the definition revision/digest, the request digest (request-id
-- idempotency), a result columnar snapshot when it succeeds, and evidence. A failed run never
-- creates a snapshot.
--
-- Rollback (manifest behaviour only; Parquet result objects stay content-addressed and are never
-- touched):
--   REVOKE ALL ON metaontoos_data.compute_runs FROM metaontoos_ontology_app;
--   REVOKE ALL ON metaontoos_data.compute_definitions FROM metaontoos_ontology_app;
--   DROP TABLE IF EXISTS metaontoos_data.compute_runs;
--   DROP TABLE IF EXISTS metaontoos_data.compute_definitions;
--   ALTER TABLE metaontoos_data.columnar_snapshots DROP CONSTRAINT IF EXISTS columnar_snapshots_source_kind_check;
--   ALTER TABLE metaontoos_data.columnar_snapshots ADD CONSTRAINT columnar_snapshots_source_kind_check
--     CHECK(source_kind IN ('asset','dataset','mapping-result')) NOT VALID;
-- The old CHECK is re-added NOT VALID because 0037 may have produced compute-result manifests;
-- delete those manifests first if a fully validated old constraint is required.

CREATE TABLE IF NOT EXISTS metaontoos_data.compute_definitions (
  workspace_id text NOT NULL REFERENCES metaontoos_ontology.workspaces(id) ON DELETE CASCADE,
  id uuid NOT NULL,
  name text NOT NULL CHECK(length(name) BETWEEN 1 AND 120),
  revision integer NOT NULL CHECK(revision >= 1),
  definition jsonb NOT NULL CHECK(jsonb_typeof(definition) = 'object'),
  digest text NOT NULL CHECK(digest ~ '^[a-f0-9]{64}$'),
  status text NOT NULL CHECK(status IN ('active','disabled')),
  created_by text NOT NULL CHECK(length(created_by) BETWEEN 1 AND 200),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(workspace_id, id)
);
CREATE INDEX IF NOT EXISTS compute_definitions_recent
  ON metaontoos_data.compute_definitions(workspace_id, created_at DESC, id);

CREATE TABLE IF NOT EXISTS metaontoos_data.compute_runs (
  workspace_id text NOT NULL REFERENCES metaontoos_ontology.workspaces(id) ON DELETE CASCADE,
  id uuid NOT NULL,
  definition_id uuid NOT NULL,
  definition_revision integer NOT NULL CHECK(definition_revision >= 1),
  definition_digest text NOT NULL CHECK(definition_digest ~ '^[a-f0-9]{64}$'),
  status text NOT NULL CHECK(status IN ('pending','running','succeeded','failed')),
  request_digest text NOT NULL CHECK(request_digest ~ '^[a-f0-9]{64}$'),
  result_snapshot_id uuid NULL,
  result_row_count integer NULL CHECK(result_row_count IS NULL OR result_row_count >= 0),
  error_code text NULL CHECK(error_code IS NULL OR length(error_code) BETWEEN 1 AND 80),
  evidence jsonb NOT NULL DEFAULT '{}'::jsonb CHECK(jsonb_typeof(evidence) = 'object'),
  created_at timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz NULL,
  PRIMARY KEY(workspace_id, id),
  FOREIGN KEY(workspace_id, definition_id)
    REFERENCES metaontoos_data.compute_definitions(workspace_id, id) ON DELETE RESTRICT
);
CREATE INDEX IF NOT EXISTS compute_runs_recent
  ON metaontoos_data.compute_runs(workspace_id, definition_id, created_at DESC, id);
-- A repeated request id on the same definition is the same run, even across concurrent callers.
CREATE UNIQUE INDEX IF NOT EXISTS compute_runs_request
  ON metaontoos_data.compute_runs(workspace_id, definition_id, request_digest);

ALTER TABLE metaontoos_data.compute_definitions ENABLE ROW LEVEL SECURITY;
ALTER TABLE metaontoos_data.compute_definitions FORCE ROW LEVEL SECURITY;
DO $$ BEGIN
  IF NOT EXISTS(SELECT FROM pg_policies WHERE schemaname='metaontoos_data' AND tablename='compute_definitions' AND policyname='workspace_scope') THEN
    CREATE POLICY workspace_scope ON metaontoos_data.compute_definitions TO metaontoos_ontology_app
      USING(workspace_id = current_setting('metaontoos.workspace_id', true))
      WITH CHECK(workspace_id = current_setting('metaontoos.workspace_id', true));
  END IF;
END $$;

ALTER TABLE metaontoos_data.compute_runs ENABLE ROW LEVEL SECURITY;
ALTER TABLE metaontoos_data.compute_runs FORCE ROW LEVEL SECURITY;
DO $$ BEGIN
  IF NOT EXISTS(SELECT FROM pg_policies WHERE schemaname='metaontoos_data' AND tablename='compute_runs' AND policyname='workspace_scope') THEN
    CREATE POLICY workspace_scope ON metaontoos_data.compute_runs TO metaontoos_ontology_app
      USING(workspace_id = current_setting('metaontoos.workspace_id', true))
      WITH CHECK(workspace_id = current_setting('metaontoos.workspace_id', true));
  END IF;
END $$;

REVOKE ALL ON metaontoos_data.compute_definitions FROM PUBLIC, metaontoos_ontology_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON metaontoos_data.compute_definitions TO metaontoos_ontology_app;
REVOKE ALL ON metaontoos_data.compute_runs FROM PUBLIC, metaontoos_ontology_app;
GRANT SELECT, INSERT, UPDATE ON metaontoos_data.compute_runs TO metaontoos_ontology_app;

DO $$ BEGIN
  IF EXISTS(
    SELECT FROM pg_constraint
    WHERE conname='columnar_snapshots_source_kind_check'
      AND conrelid='metaontoos_data.columnar_snapshots'::regclass
  ) THEN
    ALTER TABLE metaontoos_data.columnar_snapshots DROP CONSTRAINT columnar_snapshots_source_kind_check;
  END IF;
  ALTER TABLE metaontoos_data.columnar_snapshots ADD CONSTRAINT columnar_snapshots_source_kind_check
    CHECK(source_kind IN ('asset','dataset','mapping-result','compute-result'));
END $$;
