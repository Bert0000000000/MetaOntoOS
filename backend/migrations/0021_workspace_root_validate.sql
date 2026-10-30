-- Promote the single-root constraint to fully validated.
--
-- Safe to re-run, and safe before 0020 has run: it no-ops when the constraint or the shared schema
-- is absent. Does nothing while any ontology row lacks a shared root; prints the count so the
-- operator can see what is still outstanding. Once every workspace is registered, this performs a
-- full scan and marks the constraint valid, after which the planner may rely on it.

DO $$ DECLARE missing bigint; BEGIN
  IF to_regclass('metaontoos_shared.workspaces') IS NULL THEN RETURN; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'workspaces_shared_root_fk') THEN
    RAISE NOTICE 'workspace root constraint absent: nothing to validate';
    RETURN;
  END IF;
  SELECT count(*) INTO missing
    FROM metaontoos_ontology.workspaces o
   WHERE NOT EXISTS (SELECT 1 FROM metaontoos_shared.workspaces s WHERE s.id = o.id);
  IF missing > 0 THEN
    RAISE NOTICE 'workspace_root_missing=% — constraint stays NOT VALID', missing;
  ELSE
    ALTER TABLE metaontoos_ontology.workspaces VALIDATE CONSTRAINT workspaces_shared_root_fk;
  END IF;
END $$;
