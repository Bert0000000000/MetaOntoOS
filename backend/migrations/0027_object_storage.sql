-- Object storage for original files.
--
-- `recognition_attachments.original` holds the bytes in PostgreSQL today, which is the remaining
-- structural problem the architecture page still marks as 待修. Externalising it is a three-step
-- switch that never stops the business:
--
--   1. this migration adds `storage_key` and the registry table; writes start dual-writing
--   2. reads prefer the object store and fall back to the column while the backfill runs
--   3. after every stored object is verified by sha256, a later migration drops `original`
--
-- Nothing here removes or rewrites the bytea column, so every step is reversible until step 3.
--
-- `metaontoos_storage.objects` is a registry, not an authority: the object store owns the bytes and
-- sha256 proves they match. Rows are append-only for the application role, matching the rule that
-- derived and evidence tables are not edited in place.

CREATE SCHEMA IF NOT EXISTS metaontoos_storage;

CREATE TABLE IF NOT EXISTS metaontoos_storage.objects (
  workspace_id text NOT NULL REFERENCES metaontoos_shared.workspaces(id) ON DELETE RESTRICT,
  sha256 text NOT NULL CHECK(sha256 ~ '^[a-f0-9]{64}$'),
  size bigint NOT NULL CHECK(size>=0),
  content_type text NOT NULL CHECK(length(content_type) BETWEEN 1 AND 200),
  storage_key text NOT NULL CHECK(length(storage_key) BETWEEN 1 AND 500),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(workspace_id,sha256)
);

ALTER TABLE metaontoos_ontology.recognition_attachments
  ADD COLUMN IF NOT EXISTS storage_key text CHECK(storage_key IS NULL OR length(storage_key) BETWEEN 1 AND 500);

CREATE INDEX IF NOT EXISTS recognition_attachments_unexternalised
  ON metaontoos_ontology.recognition_attachments(workspace_id)
  WHERE storage_key IS NULL;

ALTER TABLE metaontoos_storage.objects ENABLE ROW LEVEL SECURITY;
ALTER TABLE metaontoos_storage.objects FORCE ROW LEVEL SECURITY;
DO $$ BEGIN
  IF NOT EXISTS(SELECT FROM pg_policies WHERE schemaname='metaontoos_storage' AND tablename='objects' AND policyname='workspace_scope') THEN
    CREATE POLICY workspace_scope ON metaontoos_storage.objects TO metaontoos_ontology_app
      USING(workspace_id=current_setting('metaontoos.workspace_id',true))
      WITH CHECK(workspace_id=current_setting('metaontoos.workspace_id',true));
  END IF;
END $$;

REVOKE ALL ON SCHEMA metaontoos_storage FROM PUBLIC;
GRANT USAGE ON SCHEMA metaontoos_storage TO metaontoos_ontology_app;
REVOKE ALL ON metaontoos_storage.objects FROM PUBLIC,metaontoos_ontology_app;
GRANT SELECT,INSERT ON metaontoos_storage.objects TO metaontoos_ontology_app;
