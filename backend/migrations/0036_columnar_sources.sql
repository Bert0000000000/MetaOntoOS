-- Columnar snapshots gain dataset / mapping-result sources, deletion and verification evidence.
--
-- 0034 modelled a snapshot as an immutable Parquet export of one table asset. R4b also exports the
-- committed rows of an integration dataset and the materialized objects of a committed mapping run.
-- The manifest stays append-only: the new columns are nullable, existing ('asset') rows are
-- untouched, and deleting a snapshot removes only this manifest row (the content-addressed Parquet
-- object remains readable until bucket lifecycle collects it).
--
-- Rollback (only the manifest behaviour is reversed; Parquet objects are never touched):
--   REVOKE DELETE ON metaontoos_data.columnar_snapshots FROM metaontoos_ontology_app;
--   REVOKE UPDATE(verified_at,verified_sha256) ON metaontoos_data.columnar_snapshots FROM metaontoos_ontology_app;
--   ALTER TABLE metaontoos_data.columnar_snapshots DROP CONSTRAINT IF EXISTS columnar_snapshots_verified_sha256_check;
--   ALTER TABLE metaontoos_data.columnar_snapshots DROP COLUMN IF EXISTS verified_sha256;
--   ALTER TABLE metaontoos_data.columnar_snapshots DROP COLUMN IF EXISTS verified_at;
--   ALTER TABLE metaontoos_data.columnar_snapshots DROP CONSTRAINT IF EXISTS columnar_snapshots_source_kind_check;
--   ALTER TABLE metaontoos_data.columnar_snapshots ADD CONSTRAINT columnar_snapshots_source_kind_check
--     CHECK(source_kind IN ('asset')) NOT VALID;
-- The old CHECK is re-added NOT VALID so non-asset manifests created by R4b do not block the
-- rollback; remove those manifests first if a fully validated old constraint is required.

ALTER TABLE metaontoos_data.columnar_snapshots ADD COLUMN IF NOT EXISTS verified_at timestamptz;
ALTER TABLE metaontoos_data.columnar_snapshots ADD COLUMN IF NOT EXISTS verified_sha256 text;

DO $$ BEGIN
  -- 0034 created the CHECK inline, so PostgreSQL named it columnar_snapshots_source_kind_check.
  -- Widen it in place; existing rows are all 'asset' and remain valid.
  IF EXISTS(
    SELECT FROM pg_constraint
    WHERE conname='columnar_snapshots_source_kind_check'
      AND conrelid='metaontoos_data.columnar_snapshots'::regclass
  ) THEN
    ALTER TABLE metaontoos_data.columnar_snapshots DROP CONSTRAINT columnar_snapshots_source_kind_check;
  END IF;
  ALTER TABLE metaontoos_data.columnar_snapshots ADD CONSTRAINT columnar_snapshots_source_kind_check
    CHECK(source_kind IN ('asset','dataset','mapping-result'));
END $$;

DO $$ BEGIN
  IF NOT EXISTS(
    SELECT FROM pg_constraint
    WHERE conname='columnar_snapshots_verified_sha256_check'
      AND conrelid='metaontoos_data.columnar_snapshots'::regclass
  ) THEN
    ALTER TABLE metaontoos_data.columnar_snapshots ADD CONSTRAINT columnar_snapshots_verified_sha256_check
      CHECK(verified_sha256 IS NULL OR verified_sha256 ~ '^[a-f0-9]{64}$');
  END IF;
END $$;

-- Deletion removes only the manifest. RLS and the workspace policy still decide which rows are
-- visible; the application role additionally needs DELETE because 0034 granted SELECT and INSERT.
-- Verification writes only its own two evidence columns, so UPDATE stays column-scoped.
GRANT DELETE ON metaontoos_data.columnar_snapshots TO metaontoos_ontology_app;
GRANT UPDATE(verified_at,verified_sha256) ON metaontoos_data.columnar_snapshots TO metaontoos_ontology_app;
