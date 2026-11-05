-- OpenLineage-compatible event outbox (T6.3).
--
-- One row is one immutable OpenLineage-shaped event produced by a data-center business write.
-- The event is inserted in the same PostgreSQL transaction as the business state change, so a
-- rolled-back run/save/backfill leaves no event. The event id is deterministic (derived from the
-- workspace, aggregate and transition), so a retried business call is an
-- INSERT ... ON CONFLICT DO NOTHING instead of a duplicate event.
--
-- Columns:
--   status        pending -> delivered, or pending -> failed after maxAttempts
--   attempts      delivery attempts claimed; incremented when a relay claims the row (a crash
--                 consumes retry budget, like the scheduler dispatch ledger)
--   replays       explicit operator replays (at most 3); attempts are never reset
--   claim_owner / claim_until
--                 short relay lease so concurrent relay instances do not both deliver. The sink
--                 Idempotency-Key remains `<event id>`, the cross-process duplicate guard
--   available_at  next retry time (exponential backoff)
--   payload       bounded OpenLineage JSON (<= 64 KiB; oversized facets are truncated and the
--                 event carries `_truncated:true`)
--
-- `event_delivery_attempts` is append-only evidence, one row per claimed attempt. It is never
-- updated or deleted by the runtime.
--
-- Rollback (add-only migration; both objects are only referenced by this iteration):
--   REVOKE ALL ON metaontoos_data.event_delivery_attempts FROM metaontoos_ontology_app;
--   REVOKE ALL ON metaontoos_data.event_outbox FROM metaontoos_ontology_app;
--   DROP TABLE IF EXISTS metaontoos_data.event_delivery_attempts;
--   DROP TABLE IF EXISTS metaontoos_data.event_outbox;
-- The indexes and workspace policies are owned by the tables and drop with them.

CREATE TABLE IF NOT EXISTS metaontoos_data.event_outbox (
  workspace_id text NOT NULL REFERENCES metaontoos_ontology.workspaces(id) ON DELETE CASCADE,
  id uuid NOT NULL,
  occurred_at timestamptz NOT NULL DEFAULT now(),
  event_type text NOT NULL CHECK(event_type IN ('START','RUNNING','COMPLETE','FAIL','ABORT','DATASET')),
  aggregate_kind text NOT NULL CHECK(aggregate_kind IN ('run','dataset','backfill')),
  aggregate_id text NOT NULL CHECK(length(aggregate_id) BETWEEN 1 AND 200),
  payload jsonb NOT NULL CHECK(jsonb_typeof(payload) = 'object' AND octet_length(payload::text) <= 65536),
  status text NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','delivered','failed')),
  attempts integer NOT NULL DEFAULT 0 CHECK(attempts BETWEEN 0 AND 1000000),
  replays integer NOT NULL DEFAULT 0 CHECK(replays BETWEEN 0 AND 3),
  last_error text NULL CHECK(last_error IS NULL OR length(last_error) BETWEEN 1 AND 240),
  available_at timestamptz NOT NULL DEFAULT now(),
  claim_owner text NULL CHECK(claim_owner IS NULL OR length(claim_owner) BETWEEN 1 AND 120),
  claim_until timestamptz NULL,
  delivered_at timestamptz NULL,
  last_replayed_at timestamptz NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(workspace_id, id),
  CHECK((claim_owner IS NULL) = (claim_until IS NULL)),
  -- A delivered row always carries its delivery time; a replay clears both before redelivery.
  CHECK((status = 'delivered') = (delivered_at IS NOT NULL))
);
-- Relay claim scans only pending rows ordered by their retry time.
CREATE INDEX IF NOT EXISTS event_outbox_claim
  ON metaontoos_data.event_outbox(workspace_id, status, available_at);
-- The run-center/list and export cursors are newest-first.
CREATE INDEX IF NOT EXISTS event_outbox_recent
  ON metaontoos_data.event_outbox(workspace_id, occurred_at DESC, id);

CREATE TABLE IF NOT EXISTS metaontoos_data.event_delivery_attempts (
  workspace_id text NOT NULL REFERENCES metaontoos_ontology.workspaces(id) ON DELETE CASCADE,
  outbox_id uuid NOT NULL,
  attempt integer NOT NULL CHECK(attempt >= 1),
  at timestamptz NOT NULL DEFAULT now(),
  status text NOT NULL CHECK(status IN ('delivered','failed')),
  error_code text NULL CHECK(error_code IS NULL OR length(error_code) BETWEEN 1 AND 80),
  PRIMARY KEY(workspace_id, outbox_id, attempt),
  FOREIGN KEY(workspace_id, outbox_id)
    REFERENCES metaontoos_data.event_outbox(workspace_id, id) ON DELETE CASCADE
);

ALTER TABLE metaontoos_data.event_outbox ENABLE ROW LEVEL SECURITY;
ALTER TABLE metaontoos_data.event_outbox FORCE ROW LEVEL SECURITY;
DO $$ BEGIN
  IF NOT EXISTS(SELECT FROM pg_policies WHERE schemaname='metaontoos_data' AND tablename='event_outbox' AND policyname='workspace_scope') THEN
    CREATE POLICY workspace_scope ON metaontoos_data.event_outbox TO metaontoos_ontology_app
      USING(workspace_id = current_setting('metaontoos.workspace_id', true))
      WITH CHECK(workspace_id = current_setting('metaontoos.workspace_id', true));
  END IF;
END $$;

ALTER TABLE metaontoos_data.event_delivery_attempts ENABLE ROW LEVEL SECURITY;
ALTER TABLE metaontoos_data.event_delivery_attempts FORCE ROW LEVEL SECURITY;
DO $$ BEGIN
  IF NOT EXISTS(SELECT FROM pg_policies WHERE schemaname='metaontoos_data' AND tablename='event_delivery_attempts' AND policyname='workspace_scope') THEN
    CREATE POLICY workspace_scope ON metaontoos_data.event_delivery_attempts TO metaontoos_ontology_app
      USING(workspace_id = current_setting('metaontoos.workspace_id', true))
      WITH CHECK(workspace_id = current_setting('metaontoos.workspace_id', true));
  END IF;
END $$;

REVOKE ALL ON metaontoos_data.event_outbox FROM PUBLIC, metaontoos_ontology_app;
-- Events are inserted once by a business transaction and updated only by the relay/replay.
GRANT SELECT, INSERT, UPDATE ON metaontoos_data.event_outbox TO metaontoos_ontology_app;
REVOKE ALL ON metaontoos_data.event_delivery_attempts FROM PUBLIC, metaontoos_ontology_app;
-- Delivery evidence is append-only.
GRANT SELECT, INSERT ON metaontoos_data.event_delivery_attempts TO metaontoos_ontology_app;
