-- File-asset mapping freezes a worksheet with `SELECT ... FOR SHARE` before scanning it.
--
-- PostgreSQL requires UPDATE on the table for any row-locking read, so the SELECT,INSERT granted
-- by 0010 (and restored by 0029) makes DataMappingService.assetSnapshot fail with 42501 and every
-- precheck against a file asset answer 500 PERSISTENCE_FAILED. The table stays logically immutable
-- — no code path updates a dataset — the privilege exists only so the lock can be taken.
--
-- Grouped with the ontology runner because 0001 revokes every privilege in the schema on each pass
-- and re-grants only its own four tables; this file therefore has to run after it. It is a no-op
-- wherever the recognition tables were never created.

DO $$ BEGIN
  IF to_regclass('metaontoos_ontology.recognition_data_sets') IS NOT NULL THEN
    GRANT UPDATE ON metaontoos_ontology.recognition_data_sets TO metaontoos_ontology_app;
  END IF;
END $$;
