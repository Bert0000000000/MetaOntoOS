-- `metaontoos_storage.objects` is bookkeeping, not an authority: it records where a workspace's
-- objects live, while the object store owns the bytes. A RESTRICT foreign key made deleting a
-- workspace fail until every registry row was removed first, which turned bookkeeping into a
-- deletion gate and broke test cleanup for every upload path.
--
-- Cascade instead: deleting a workspace removes its registry rows. Objects left in the bucket are
-- an orphan/lifecycle concern, not a reason to refuse an otherwise legitimate workspace deletion.
--
-- Rollback: drop and re-add the constraint with ON DELETE RESTRICT.

ALTER TABLE metaontoos_storage.objects DROP CONSTRAINT IF EXISTS objects_workspace_id_fkey;
ALTER TABLE metaontoos_storage.objects ADD CONSTRAINT objects_workspace_id_fkey
  FOREIGN KEY (workspace_id) REFERENCES metaontoos_shared.workspaces(id) ON DELETE CASCADE;
