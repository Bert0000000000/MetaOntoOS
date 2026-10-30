-- Single workspace root.
--
-- Before this migration the platform had two independent workspace tables:
--   * metaontoos_ontology.workspaces  (ontology, recognition, data, application)
--   * metaontoos_shared.workspaces    (shared, identity, ai, personal_ai)
-- Each was created lazily by its own bootstrap and nothing constrained them to agree, so a
-- workspace row could exist on one side and not the other, and deleting a workspace cascaded on
-- one side only.
--
-- NOT VALID deliberately skips the scan of existing rows: it enforces every new write without a
-- long lock and without failing on a legacy orphan. `ensureWorkspaceRoot` (backend/src/shared/
-- workspace-root.ts) creates the missing shared root on the next write. Run
-- 0021_workspace_root_validate.sql afterwards to promote the constraint once no orphans remain.
--
-- Guarded on the shared schema: this file also ships in the ontology-only runner, which may run
-- before 0002_shared.sql on a fresh database. Skipping is safe; the next run picks it up.

DO $$ BEGIN
  IF to_regclass('metaontoos_shared.workspaces') IS NULL THEN
    RAISE NOTICE 'workspace root skipped: metaontoos_shared.workspaces not present yet';
  ELSIF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'workspaces_shared_root_fk') THEN
    ALTER TABLE metaontoos_ontology.workspaces
      ADD CONSTRAINT workspaces_shared_root_fk
      FOREIGN KEY (id) REFERENCES metaontoos_shared.workspaces(id) ON DELETE RESTRICT NOT VALID;
  END IF;
END $$;

-- Report, never repair. Repairing a workspace root is a business decision, not a migration step.
DO $$ DECLARE missing bigint; BEGIN
  IF to_regclass('metaontoos_shared.workspaces') IS NULL THEN RETURN; END IF;
  SELECT count(*) INTO missing
    FROM metaontoos_ontology.workspaces o
   WHERE NOT EXISTS (SELECT 1 FROM metaontoos_shared.workspaces s WHERE s.id = o.id);
  IF missing > 0 THEN
    RAISE NOTICE 'workspace_root_missing=% — created by ensureWorkspaceRoot on next write', missing;
  END IF;
END $$;
