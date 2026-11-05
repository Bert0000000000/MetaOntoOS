-- Partitioned runs and bounded backfill requests (T6.2).
--
-- `integration_runs.partition_key` is an optional calendar day (`YYYY-MM-DD`). A run without a key
-- keeps exactly the previous semantics; a partitioned run carries the key in its own column and in
-- `snapshot.partition` so filtering evidence survives with the immutable run. The unique key of a
-- run remains `UNIQUE(workspace_id, request_id)`: a deterministic partition request id means a
-- replay of the same partition returns the same run, while a different request id for the same
-- partition is recorded as a new revision instead of overwriting history.
--
-- `backfill_requests` stores the operator request and its bounded progress:
--   plan     the ordered list of partition keys (at most 31 days per request)
--   summary  one entry per partition: key/status/runId/rowCount/errorCode/attempt
-- States:
--   queued    accepted; partitions are being created one at a time
--   running   at least one partition run was created
--   succeeded every partition run succeeded (a zero-row partition is still a success)
--   failed    at least one partition failed; successful partitions stay readable
--   cancelled explicitly cancelled; running partitions are cancelled through the existing run path
-- A backfill never stores business rows and never replaces a partition's last usable version when a
-- partition run fails.
--
-- Rollback (add-only migration; both objects are only referenced by this iteration):
--   REVOKE ALL ON metaontoos_data.backfill_requests FROM metaontoos_ontology_app;
--   DROP TABLE IF EXISTS metaontoos_data.backfill_requests;
--   DROP INDEX IF EXISTS metaontoos_data.integration_runs_partition_recent;
--   ALTER TABLE metaontoos_data.integration_runs DROP COLUMN IF EXISTS partition_key;

ALTER TABLE metaontoos_data.integration_runs
  ADD COLUMN IF NOT EXISTS partition_key text NULL
  CONSTRAINT integration_runs_partition_key_format
  CHECK(partition_key IS NULL OR partition_key ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$');

-- The partition list reads the newest run per key; `started_at` is the run table's existing
-- ordering column (there is no `created_at` on integration_runs).
CREATE INDEX IF NOT EXISTS integration_runs_partition_recent
  ON metaontoos_data.integration_runs(workspace_id, dataset_id, partition_key, started_at DESC);

CREATE TABLE IF NOT EXISTS metaontoos_data.backfill_requests (
  workspace_id text NOT NULL REFERENCES metaontoos_ontology.workspaces(id) ON DELETE CASCADE,
  id uuid NOT NULL,
  dataset_id text NOT NULL CHECK(dataset_id ~ '^[a-f0-9]{64}$'),
  request_id uuid NOT NULL,
  unit text NOT NULL DEFAULT 'day' CHECK(unit IN ('day')),
  start_date date NOT NULL,
  end_date date NOT NULL,
  state text NOT NULL CHECK(state IN ('queued','running','succeeded','failed','cancelled')),
  plan jsonb NOT NULL DEFAULT '[]'::jsonb CHECK(jsonb_typeof(plan) = 'array'),
  summary jsonb NOT NULL DEFAULT '[]'::jsonb CHECK(jsonb_typeof(summary) = 'array'),
  created_by text NOT NULL CHECK(length(created_by) BETWEEN 1 AND 200),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(workspace_id, id),
  UNIQUE(workspace_id, request_id),
  FOREIGN KEY(workspace_id, dataset_id)
    REFERENCES metaontoos_data.integration_datasets(workspace_id, id) ON DELETE CASCADE,
  -- The end date is exclusive; a request covers at most PARTITION_MAX_DAYS (31) calendar days.
  CHECK(start_date < end_date),
  CHECK(end_date - start_date <= 31),
  CHECK(jsonb_array_length(plan) <= 31),
  CHECK(jsonb_array_length(summary) <= 31)
);
CREATE INDEX IF NOT EXISTS backfill_requests_recent
  ON metaontoos_data.backfill_requests(workspace_id, dataset_id, created_at DESC, id);

ALTER TABLE metaontoos_data.backfill_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE metaontoos_data.backfill_requests FORCE ROW LEVEL SECURITY;
DO $$ BEGIN
  IF NOT EXISTS(SELECT FROM pg_policies WHERE schemaname='metaontoos_data' AND tablename='backfill_requests' AND policyname='workspace_scope') THEN
    CREATE POLICY workspace_scope ON metaontoos_data.backfill_requests TO metaontoos_ontology_app
      USING(workspace_id = current_setting('metaontoos.workspace_id', true))
      WITH CHECK(workspace_id = current_setting('metaontoos.workspace_id', true));
  END IF;
END $$;

REVOKE ALL ON metaontoos_data.backfill_requests FROM PUBLIC, metaontoos_ontology_app;
-- Backfill records are operational evidence; the runtime updates progress but never deletes.
GRANT SELECT, INSERT, UPDATE ON metaontoos_data.backfill_requests TO metaontoos_ontology_app;
