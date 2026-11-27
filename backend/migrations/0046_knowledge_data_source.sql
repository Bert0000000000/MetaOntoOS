-- Knowledge ingest must cite a Data Center source (D3): documents now carry the source identity and
-- the digest of the asset/dataset revision observed at ingest. Legacy manual/file/http rows remain
-- readable; only new writes are constrained to `dataset`/`asset` with a bounded digest.
--
-- The Data Center stays the only writer of its tables: knowledge stores a read-only reference and a
-- snapshot digest, not a copy of the source row.
--
-- Rollback: legacy rows are re-labelled `manual` (the pre-D3 shape cannot represent a Data Center
-- reference), then the new columns/constraints are removed and the original source_kind CHECK is
-- restored.

ALTER TABLE metaontoos_knowledge.documents ADD COLUMN IF NOT EXISTS source_id text;
ALTER TABLE metaontoos_knowledge.documents ADD COLUMN IF NOT EXISTS source_digest text;

ALTER TABLE metaontoos_knowledge.documents DROP CONSTRAINT IF EXISTS documents_source_kind_check;
ALTER TABLE metaontoos_knowledge.documents ADD CONSTRAINT documents_source_kind_check
  CHECK (source_kind IN ('file','http','manual','dataset','asset'));

ALTER TABLE metaontoos_knowledge.documents ADD CONSTRAINT documents_source_identity_check
  CHECK (
    (source_kind IN ('dataset','asset') AND source_id IS NOT NULL AND length(source_id) BETWEEN 1 AND 1500 AND source_digest ~ '^[a-f0-9]{64}$')
    OR (source_kind IN ('file','http','manual') AND source_id IS NULL AND source_digest IS NULL)
  );

-- Rollback:
-- UPDATE metaontoos_knowledge.documents SET source_kind='manual' WHERE source_kind IN ('dataset','asset');
-- ALTER TABLE metaontoos_knowledge.documents DROP CONSTRAINT IF EXISTS documents_source_identity_check;
-- ALTER TABLE metaontoos_knowledge.documents DROP CONSTRAINT IF EXISTS documents_source_kind_check;
-- ALTER TABLE metaontoos_knowledge.documents ADD CONSTRAINT documents_source_kind_check CHECK (source_kind IN ('file','http','manual'));
-- ALTER TABLE metaontoos_knowledge.documents DROP COLUMN IF EXISTS source_digest;
-- ALTER TABLE metaontoos_knowledge.documents DROP COLUMN IF EXISTS source_id;
