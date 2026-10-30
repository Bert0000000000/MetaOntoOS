-- Drop the in-database copy of original files.
--
-- Decision (2026-10-30): object storage is a required dependency. `recognition_attachments` keeps
-- only the content hash and the storage key; bytes live in the object store. A write without a
-- configured store now fails with OBJECT_STORAGE_UNAVAILABLE rather than creating a task row with
-- no file behind it.
--
-- The drop is refused while any row still lacks a `storage_key`: dropping then would destroy the
-- only copy of that file. The backfill must have run and verified every row first.
--
-- Rollback: restore the verified dump (`backend/.local/backups/metaontoos.dump`). The bytes cannot be
-- recreated by a migration alone — they would have to be pulled back out of the object store.

DO $$
DECLARE pending bigint;
BEGIN
  IF to_regclass('metaontoos_ontology.recognition_attachments') IS NULL THEN
    RAISE NOTICE 'original column skipped: table absent';
    RETURN;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
     WHERE table_schema='metaontoos_ontology' AND table_name='recognition_attachments' AND column_name='original'
  ) THEN
    RAISE NOTICE 'original column already dropped';
    RETURN;
  END IF;

  SELECT count(*) INTO pending FROM metaontoos_ontology.recognition_attachments WHERE storage_key IS NULL;
  IF pending > 0 THEN
    RAISE EXCEPTION 'original_not_externalised: % attachment(s) still have no storage_key; run the backfill first', pending;
  END IF;

  ALTER TABLE metaontoos_ontology.recognition_attachments DROP COLUMN original;
  RAISE NOTICE 'original column dropped; bytes live in the object store';
END $$;
