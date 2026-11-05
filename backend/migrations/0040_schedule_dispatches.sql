-- Built-in scheduler dispatch ledger.
--
-- One row represents exactly one due slot of one dataset. The slot time is part of the primary
-- key, so repeated polling of the same missed slot is an INSERT ... ON CONFLICT DO NOTHING and
-- never creates a second dispatch. `request_id` is the deterministic UUID derived from
-- (dataset_id, slot) by `scheduleRequestId`; it is unique per workspace and is handed unchanged to
-- the existing idempotent integration run path, so a retried or lease-recovered dispatch reuses the
-- same run instead of creating another one.
--
-- States:
--   pending   enqueued and claimable at/after next_attempt_at
--   leased    claimed by a worker; lease_expires_at is the recovery deadline
--   running   the worker is executing the runner (its run may still be pending/running)
--   succeeded the due slot was accepted by the idempotent run path; run_id is the evidence link
--   failed    the trigger failed; attempt < max_attempts means it is retryable at next_attempt_at
--             (exponential backoff), attempt >= max_attempts is terminal until an explicit retry
--   cancelled an operator cancelled a pending/retryable dispatch
--
-- A failed dispatch never mutates dataset facts: the dispatch table stores no rows and the run path
-- keeps the last usable version when a run fails.
--
-- Rollback (add-only migration; nothing else references this table):
--   REVOKE ALL ON metaontoos_data.schedule_dispatches FROM metaontoos_ontology_app;
--   DROP TABLE IF EXISTS metaontoos_data.schedule_dispatches;
-- The indexes and the workspace policy are owned by the table and drop with it.

CREATE TABLE IF NOT EXISTS metaontoos_data.schedule_dispatches (
  workspace_id text NOT NULL REFERENCES metaontoos_ontology.workspaces(id) ON DELETE CASCADE,
  dataset_id text NOT NULL CHECK(dataset_id ~ '^[a-f0-9]{64}$'),
  slot timestamptz NOT NULL,
  request_id text NOT NULL CHECK(request_id ~ '^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$'),
  state text NOT NULL CHECK(state IN ('pending','leased','running','succeeded','failed','cancelled')),
  attempt integer NOT NULL DEFAULT 0 CHECK(attempt >= 0),
  max_attempts integer NOT NULL DEFAULT 3 CHECK(max_attempts BETWEEN 1 AND 10),
  lease_owner text NULL CHECK(lease_owner IS NULL OR length(lease_owner) BETWEEN 1 AND 120),
  lease_expires_at timestamptz NULL,
  run_id uuid NULL,
  error_code text NULL CHECK(error_code IS NULL OR length(error_code) BETWEEN 1 AND 80),
  next_attempt_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(workspace_id, dataset_id, slot),
  UNIQUE(workspace_id, request_id),
  CHECK((state IN ('leased','running')) = (lease_owner IS NOT NULL AND lease_expires_at IS NOT NULL))
);
-- Claim scans only claimable states ordered by their retry time.
CREATE INDEX IF NOT EXISTS schedule_dispatches_claim
  ON metaontoos_data.schedule_dispatches(workspace_id, state, next_attempt_at);
-- The run-center list is newest-first and can be filtered by dataset.
CREATE INDEX IF NOT EXISTS schedule_dispatches_recent
  ON metaontoos_data.schedule_dispatches(workspace_id, updated_at DESC, dataset_id, slot);
-- At most one active dispatch per dataset even across worker instances: the lease is the dataset lock.
CREATE UNIQUE INDEX IF NOT EXISTS schedule_dispatches_one_active
  ON metaontoos_data.schedule_dispatches(workspace_id, dataset_id)
  WHERE state IN ('leased','running');

ALTER TABLE metaontoos_data.schedule_dispatches ENABLE ROW LEVEL SECURITY;
ALTER TABLE metaontoos_data.schedule_dispatches FORCE ROW LEVEL SECURITY;
DO $$ BEGIN
  IF NOT EXISTS(SELECT FROM pg_policies WHERE schemaname='metaontoos_data' AND tablename='schedule_dispatches' AND policyname='workspace_scope') THEN
    CREATE POLICY workspace_scope ON metaontoos_data.schedule_dispatches TO metaontoos_ontology_app
      USING(workspace_id = current_setting('metaontoos.workspace_id', true))
      WITH CHECK(workspace_id = current_setting('metaontoos.workspace_id', true));
  END IF;
END $$;

REVOKE ALL ON metaontoos_data.schedule_dispatches FROM PUBLIC, metaontoos_ontology_app;
-- The worker and the run center only insert, read and update dispatch state; they never delete.
GRANT SELECT, INSERT, UPDATE ON metaontoos_data.schedule_dispatches TO metaontoos_ontology_app;
