-- In-app notifications for the data center run center (T6.4).
--
-- One row is one operator-facing notification. Notifications are operational evidence, not a
-- second copy of business facts: the bounded `detail` object carries identifiers, counts and a
-- message, never source row values or credentials.
--
-- Kinds:
--   run-failed       a sync/query run reached failed or interrupted
--   quality-failed   a quality evaluation failed for the current rule/structure version
--   dataset-stale    the newest successful run is older than the dataset threshold (worker)
--
-- Deduplication:
--   UNIQUE(workspace_id, dedupe_key). The deterministic key makes a retried business write or a
--   repeated stale scan an ON CONFLICT DO NOTHING instead of a second notification:
--     run-failed:<dataset>:<runId>
--     quality-failed:<dataset>:<rulesVersion>:<structureVersion>
--     dataset-stale:<dataset>:<UTC date>
--   A run failure for the same dataset within 30 minutes merges into the existing notification
--   (detail.failures increments, detail.lastRunId/lastFailedAt advance) instead of creating noise.
--   A quality notification re-arms only when the rules version or structure version changes.
--
-- States: unread -> read | dismissed. `read_at` is set for both terminal read states.
--
-- Rollback (add-only migration; nothing else references this table):
--   REVOKE ALL ON metaontoos_data.notifications FROM metaontoos_ontology_app;
--   DROP TABLE IF EXISTS metaontoos_data.notifications;
-- The indexes and the workspace policy are owned by the table and drop with it.

CREATE TABLE IF NOT EXISTS metaontoos_data.notifications (
  workspace_id text NOT NULL REFERENCES metaontoos_ontology.workspaces(id) ON DELETE CASCADE,
  id uuid NOT NULL,
  kind text NOT NULL CHECK(kind IN ('run-failed','dataset-stale','quality-failed')),
  severity text NOT NULL CHECK(severity IN ('warning','critical')),
  title text NOT NULL CHECK(length(title) BETWEEN 1 AND 200),
  detail jsonb NOT NULL CHECK(jsonb_typeof(detail) = 'object' AND octet_length(detail::text) <= 8192),
  dataset_id text NULL CHECK(dataset_id IS NULL OR dataset_id ~ '^[a-f0-9]{64}$'),
  run_id uuid NULL,
  dedupe_key text NOT NULL CHECK(length(dedupe_key) BETWEEN 1 AND 300),
  status text NOT NULL DEFAULT 'unread' CHECK(status IN ('unread','read','dismissed')),
  created_at timestamptz NOT NULL DEFAULT now(),
  read_at timestamptz NULL,
  PRIMARY KEY(workspace_id, id),
  -- A retried business write or a repeated worker scan never creates a duplicate notification.
  UNIQUE(workspace_id, dedupe_key),
  -- The inbox is newest-first filtered by status; a read/dismissed row always carries its time.
  CHECK((status IN ('read','dismissed')) = (read_at IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS notifications_recent
  ON metaontoos_data.notifications(workspace_id, status, created_at DESC, id);
-- Run failures are merged by (dataset, kind, recent window); this keeps that lookup bounded.
CREATE INDEX IF NOT EXISTS notifications_dataset_recent
  ON metaontoos_data.notifications(workspace_id, dataset_id, kind, created_at DESC);

ALTER TABLE metaontoos_data.notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE metaontoos_data.notifications FORCE ROW LEVEL SECURITY;
DO $$ BEGIN
  IF NOT EXISTS(SELECT FROM pg_policies WHERE schemaname='metaontoos_data' AND tablename='notifications' AND policyname='workspace_scope') THEN
    CREATE POLICY workspace_scope ON metaontoos_data.notifications TO metaontoos_ontology_app
      USING(workspace_id = current_setting('metaontoos.workspace_id', true))
      WITH CHECK(workspace_id = current_setting('metaontoos.workspace_id', true));
  END IF;
END $$;

REVOKE ALL ON metaontoos_data.notifications FROM PUBLIC, metaontoos_ontology_app;
-- The runtime inserts and reads/acknowledges notifications; it never deletes operator evidence.
GRANT SELECT, INSERT, UPDATE ON metaontoos_data.notifications TO metaontoos_ontology_app;
