-- Chinese-capable substring search for the knowledge base.
--
-- Measured before choosing (2026-10-30, PostgreSQL 17.6):
--
--   to_tsvector('simple','业务伙伴参与业务事项') -> '业务伙伴参与业务事项':1
--   to_tsvector('simple',...) @@ plainto_tsquery('simple','伙伴') -> false
--
-- `tsvector` has no Chinese segmenter here: the whole run becomes one token, so any substring
-- query misses. zhparser/pg_jieba are not available in this image, and pgroonga — although present
-- locally — is not a standard Supabase extension, so using it would diverge from the cloud target.
--
-- Trigram indexing works and is portable. On 5,000 synthetic rows, `body LIKE '%伙伴%'` planned as
-- `Bitmap Index Scan on ..._trgm`, and returned 1,666 rows. Note the similarity operator `%` is NOT
-- a substitute: a 2-character query against a long document scores below the default threshold and
-- returned 0 rows, so queries must use LIKE, which the same index serves.
--
-- This is lexical substring matching, not linguistic search: no synonyms, no stemming for Chinese.
-- That is an accepted interim state; if segmentation becomes a requirement it needs an extension
-- available on Supabase, chosen then.

CREATE EXTENSION IF NOT EXISTS pg_trgm;

CREATE INDEX IF NOT EXISTS documents_title_trgm
  ON metaontoos_knowledge.documents USING gin (title gin_trgm_ops);

CREATE INDEX IF NOT EXISTS chunks_text_trgm
  ON metaontoos_knowledge.chunks USING gin ("text" gin_trgm_ops);
