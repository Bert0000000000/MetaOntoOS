-- Ingest is content-addressed: the same bytes must not become two pieces of evidence.
--
-- `content_hash` was nullable and unindexed, so two concurrent uploads of the same text could both
-- insert a document and produce duplicate chunks/citations. A partial unique index keeps hashed
-- documents unique per workspace while still allowing legacy/unhashed rows.
--
-- Rollback: DROP INDEX metaontoos_knowledge.documents_content_hash;

CREATE UNIQUE INDEX IF NOT EXISTS documents_content_hash
  ON metaontoos_knowledge.documents(workspace_id, content_hash)
  WHERE content_hash IS NOT NULL;
