-- Extend the resource discriminator without rewriting existing drafts or immutable snapshots.
ALTER TABLE metaontoos_ai.resources DROP CONSTRAINT IF EXISTS resources_kind_check;
ALTER TABLE metaontoos_ai.resources ADD CONSTRAINT resources_kind_check CHECK(kind IN ('method','model'));
-- Existing method versions acquire only a discriminator; their stored config remains untouched.
ALTER TABLE metaontoos_ai.versions ADD COLUMN IF NOT EXISTS kind text NOT NULL DEFAULT 'method';
DO $$ BEGIN
 IF NOT EXISTS(SELECT FROM pg_constraint WHERE conrelid='metaontoos_ai.versions'::regclass AND conname='versions_kind_check') THEN
  ALTER TABLE metaontoos_ai.versions ADD CONSTRAINT versions_kind_check CHECK(kind IN ('method','model'));
 END IF;
END $$;
-- Preserve SELECT/INSERT-only immutable-version privileges and current RLS policies.
