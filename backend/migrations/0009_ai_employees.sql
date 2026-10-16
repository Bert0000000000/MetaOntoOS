-- Add employee metadata only; existing drafts, immutable versions, grants and RLS stay intact.
ALTER TABLE metaontoos_ai.resources DROP CONSTRAINT IF EXISTS resources_kind_check;
ALTER TABLE metaontoos_ai.resources ADD CONSTRAINT resources_kind_check CHECK(kind IN ('method','model','employee'));
ALTER TABLE metaontoos_ai.versions DROP CONSTRAINT IF EXISTS versions_kind_check;
ALTER TABLE metaontoos_ai.versions ADD CONSTRAINT versions_kind_check CHECK(kind IN ('method','model','employee'));
