-- Metadata change governance (T3.5): proposals, the append-only change log and a rebuildable
-- projection index.
--
-- Three tables, one version sequence:
--   metadata_change_proposals   declarative metadata edits awaiting approval. `change` is a
--                               bounded, closed-key JSON object (<= 16 KiB). A proposal captures
--                               the target revision it was authored against (base_revision) and is
--                               applied with a compare-and-swap against the current revision.
--   metadata_change_log         append-only evidence of every applied metadata transition. One
--                               row per target version; version restarts at 1 per target and is
--                               unique within (workspace, target_kind, target_id). Both proposal
--                               applies and direct dataset saves append here, so the sequence is
--                               shared. UPDATE and DELETE are rejected by a trigger even for the
--                               migration owner.
--   metadata_change_projection  latest-version index (one row per target). It is derived data:
--                               it can be rebuilt in full from the log and is never the authority.
--
-- Event export: every log insert also writes one metaontoos_data.event_outbox row in the same
-- transaction. It reuses the 0042 event shape (event_type DATASET, aggregate_kind dataset,
-- aggregate_id = target id) so the existing relay/export constraints stay unchanged; the
-- metadata-change facet travels in the bounded payload.
--
-- Rollback (add-only migration; nothing else references these objects):
--   REVOKE ALL ON metaontoos_data.metadata_change_projection FROM metaontoos_ontology_app;
--   REVOKE ALL ON metaontoos_data.metadata_change_log FROM metaontoos_ontology_app;
--   REVOKE ALL ON metaontoos_data.metadata_change_proposals FROM metaontoos_ontology_app;
--   DROP TRIGGER IF EXISTS metadata_change_log_immutable ON metaontoos_data.metadata_change_log;
--   DROP FUNCTION IF EXISTS metaontoos_data.reject_metadata_change_log_mutation();
--   DROP TABLE IF EXISTS metaontoos_data.metadata_change_projection;
--   DROP TABLE IF EXISTS metaontoos_data.metadata_change_log;
--   DROP TABLE IF EXISTS metaontoos_data.metadata_change_proposals;
-- The indexes and workspace policies are owned by their tables and drop with them. Event outbox
-- rows written by this feature stay under the 0042 lifecycle; the 0042 rollback removes them.

CREATE TABLE IF NOT EXISTS metaontoos_data.metadata_change_proposals (
  workspace_id text NOT NULL REFERENCES metaontoos_ontology.workspaces(id) ON DELETE CASCADE,
  id uuid NOT NULL,
  target_kind text NOT NULL CHECK(target_kind IN ('dataset')),
  target_id text NOT NULL CHECK(length(target_id) BETWEEN 1 AND 200),
  base_revision integer NOT NULL CHECK(base_revision >= 0),
  change jsonb NOT NULL CHECK(jsonb_typeof(change) = 'object' AND octet_length(change::text) <= 16384),
  digest text NOT NULL CHECK(digest ~ '^[a-f0-9]{64}$'),
  status text NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','submitted','approved','rejected','applied')),
  proposed_by text NOT NULL CHECK(length(proposed_by) BETWEEN 1 AND 200),
  proposed_at timestamptz NOT NULL DEFAULT now(),
  reviewed_by text NULL CHECK(reviewed_by IS NULL OR length(reviewed_by) BETWEEN 1 AND 200),
  reviewed_at timestamptz NULL,
  rejection_reason text NULL CHECK(rejection_reason IS NULL OR length(rejection_reason) BETWEEN 1 AND 500),
  applied_revision integer NULL CHECK(applied_revision IS NULL OR applied_revision >= 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(workspace_id, id),
  -- Terminal review states always carry reviewer evidence; rejection always carries a reason.
  CHECK((status IN ('approved','rejected','applied')) = (reviewed_by IS NOT NULL)),
  CHECK((status IN ('approved','rejected','applied')) = (reviewed_at IS NOT NULL)),
  CHECK((status = 'rejected') = (rejection_reason IS NOT NULL)),
  CHECK((status = 'applied') = (applied_revision IS NOT NULL))
);
-- Proposal list/detail: newest-first and filtered by target and state.
CREATE INDEX IF NOT EXISTS metadata_change_proposals_target
  ON metaontoos_data.metadata_change_proposals(workspace_id, target_kind, target_id, status, proposed_at DESC, id);
CREATE INDEX IF NOT EXISTS metadata_change_proposals_recent
  ON metaontoos_data.metadata_change_proposals(workspace_id, proposed_at DESC, id);

CREATE TABLE IF NOT EXISTS metaontoos_data.metadata_change_log (
  workspace_id text NOT NULL REFERENCES metaontoos_ontology.workspaces(id) ON DELETE CASCADE,
  id uuid NOT NULL,
  proposal_id uuid NULL,
  target_kind text NOT NULL CHECK(target_kind IN ('dataset')),
  target_id text NOT NULL CHECK(length(target_id) BETWEEN 1 AND 200),
  version integer NOT NULL CHECK(version >= 1),
  change_kind text NOT NULL CHECK(change_kind IN ('direct-save','proposal-apply')),
  before_digest text NOT NULL CHECK(before_digest ~ '^[a-f0-9]{64}$'),
  after_digest text NOT NULL CHECK(after_digest ~ '^[a-f0-9]{64}$'),
  actor_id text NOT NULL CHECK(length(actor_id) BETWEEN 1 AND 200),
  at timestamptz NOT NULL DEFAULT now(),
  event jsonb NOT NULL CHECK(jsonb_typeof(event) = 'object' AND octet_length(event::text) <= 16384),
  PRIMARY KEY(workspace_id, id),
  -- The shared version sequence for direct saves and proposal applies.
  UNIQUE(workspace_id, target_kind, target_id, version)
);
-- Log list cursors are newest-first; rebuild reads the newest version per target.
CREATE INDEX IF NOT EXISTS metadata_change_log_recent
  ON metaontoos_data.metadata_change_log(workspace_id, at DESC, id);
CREATE INDEX IF NOT EXISTS metadata_change_log_target
  ON metaontoos_data.metadata_change_log(workspace_id, target_kind, target_id, version DESC);
-- A proposal can be applied at most once.
CREATE UNIQUE INDEX IF NOT EXISTS metadata_change_log_proposal
  ON metaontoos_data.metadata_change_log(workspace_id, proposal_id)
  WHERE proposal_id IS NOT NULL;

CREATE OR REPLACE FUNCTION metaontoos_data.reject_metadata_change_log_mutation()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'metadata_change_log is append-only' USING ERRCODE = '55000';
END $$;
DROP TRIGGER IF EXISTS metadata_change_log_immutable ON metaontoos_data.metadata_change_log;
CREATE TRIGGER metadata_change_log_immutable
  BEFORE UPDATE OR DELETE ON metaontoos_data.metadata_change_log
  FOR EACH ROW EXECUTE FUNCTION metaontoos_data.reject_metadata_change_log_mutation();

CREATE TABLE IF NOT EXISTS metaontoos_data.metadata_change_projection (
  workspace_id text NOT NULL REFERENCES metaontoos_ontology.workspaces(id) ON DELETE CASCADE,
  target_kind text NOT NULL CHECK(target_kind IN ('dataset')),
  target_id text NOT NULL CHECK(length(target_id) BETWEEN 1 AND 200),
  version integer NOT NULL CHECK(version >= 1),
  digest text NOT NULL CHECK(digest ~ '^[a-f0-9]{64}$'),
  summary jsonb NOT NULL CHECK(jsonb_typeof(summary) = 'object' AND octet_length(summary::text) <= 16384),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(workspace_id, target_kind, target_id)
);
CREATE INDEX IF NOT EXISTS metadata_change_projection_recent
  ON metaontoos_data.metadata_change_projection(workspace_id, updated_at DESC, target_kind, target_id);

ALTER TABLE metaontoos_data.metadata_change_proposals ENABLE ROW LEVEL SECURITY;
ALTER TABLE metaontoos_data.metadata_change_proposals FORCE ROW LEVEL SECURITY;
DO $$ BEGIN
  IF NOT EXISTS(SELECT FROM pg_policies WHERE schemaname='metaontoos_data' AND tablename='metadata_change_proposals' AND policyname='workspace_scope') THEN
    CREATE POLICY workspace_scope ON metaontoos_data.metadata_change_proposals TO metaontoos_ontology_app
      USING(workspace_id = current_setting('metaontoos.workspace_id', true))
      WITH CHECK(workspace_id = current_setting('metaontoos.workspace_id', true));
  END IF;
END $$;

ALTER TABLE metaontoos_data.metadata_change_log ENABLE ROW LEVEL SECURITY;
ALTER TABLE metaontoos_data.metadata_change_log FORCE ROW LEVEL SECURITY;
DO $$ BEGIN
  IF NOT EXISTS(SELECT FROM pg_policies WHERE schemaname='metaontoos_data' AND tablename='metadata_change_log' AND policyname='workspace_scope') THEN
    CREATE POLICY workspace_scope ON metaontoos_data.metadata_change_log TO metaontoos_ontology_app
      USING(workspace_id = current_setting('metaontoos.workspace_id', true))
      WITH CHECK(workspace_id = current_setting('metaontoos.workspace_id', true));
  END IF;
END $$;

ALTER TABLE metaontoos_data.metadata_change_projection ENABLE ROW LEVEL SECURITY;
ALTER TABLE metaontoos_data.metadata_change_projection FORCE ROW LEVEL SECURITY;
DO $$ BEGIN
  IF NOT EXISTS(SELECT FROM pg_policies WHERE schemaname='metaontoos_data' AND tablename='metadata_change_projection' AND policyname='workspace_scope') THEN
    CREATE POLICY workspace_scope ON metaontoos_data.metadata_change_projection TO metaontoos_ontology_app
      USING(workspace_id = current_setting('metaontoos.workspace_id', true))
      WITH CHECK(workspace_id = current_setting('metaontoos.workspace_id', true));
  END IF;
END $$;

REVOKE ALL ON metaontoos_data.metadata_change_proposals FROM PUBLIC, metaontoos_ontology_app;
-- Proposals are updated through their state machine; the runtime never deletes them.
GRANT SELECT, INSERT, UPDATE ON metaontoos_data.metadata_change_proposals TO metaontoos_ontology_app;
REVOKE ALL ON metaontoos_data.metadata_change_log FROM PUBLIC, metaontoos_ontology_app;
-- The log is append-only: no UPDATE/DELETE grant and a trigger that also blocks the owner.
GRANT SELECT, INSERT ON metaontoos_data.metadata_change_log TO metaontoos_ontology_app;
REVOKE ALL ON metaontoos_data.metadata_change_projection FROM PUBLIC, metaontoos_ontology_app;
-- Rebuild replaces projection rows, so DELETE is required for derived data only.
GRANT SELECT, INSERT, UPDATE, DELETE ON metaontoos_data.metadata_change_projection TO metaontoos_ontology_app;
