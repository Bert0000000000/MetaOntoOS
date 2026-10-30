-- I1c: the intent now carries the model it must mirror.
--
-- Until this migration the intent held only a revision, and the dispatcher re-read the PostgreSQL
-- snapshot to derive the kernel definition. That was correct while the snapshot stayed authoritative
-- (I1a/I1b). I1c stops writing the snapshot, so the dispatcher would otherwise project a frozen
-- model — silently mirroring stale content under a new revision.
--
-- `payload` therefore holds the projected definition produced by the same transaction that bumped
-- the revision. It is cleared once the intent is applied, so the table does not accumulate model
-- copies: only intents still in flight carry data.

ALTER TABLE metaontoos_ontology.model_sync_intents
  ADD COLUMN IF NOT EXISTS payload jsonb CHECK(payload IS NULL OR jsonb_typeof(payload)='object');

-- The digest survives payload cleanup: it is what reconciliation compares the mirror against once
-- the payload is gone and the snapshot is no longer written.
ALTER TABLE metaontoos_ontology.model_sync_intents
  ADD COLUMN IF NOT EXISTS digest text CHECK(digest IS NULL OR digest ~ '^[a-f0-9]{64}$');

-- Pre-existing rows were enqueued under the old contract and have no payload; the dispatcher keeps
-- its snapshot fallback for exactly those.
CREATE INDEX IF NOT EXISTS model_sync_intents_with_payload
  ON metaontoos_ontology.model_sync_intents(workspace_id,revision)
  WHERE status='pending' AND payload IS NOT NULL;
