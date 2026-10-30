-- Restore recognition privileges wiped by the ontology runner.
--
-- `0001_ontology.sql` revokes privileges on *every* table in `metaontoos_ontology` and then grants
-- back only its own four. The ontology runner re-applies 0001 on every run, so each `migrate:local`
-- silently strips the recognition grants — observed 2026-10-30 as `42501 permission denied for
-- table recognition_tasks` on a workspace that had passed acceptance earlier the same session.
--
-- 0001 cannot simply be narrowed: the cloud ledger stores a sha256 per applied file and refuses a
-- changed history. So the repair is a later file in the same group, which therefore runs after the
-- wipe on every pass and is a no-op when the grants are already present.
--
-- The list mirrors what 0004/0010/0012/0023 grant. Tables absent from a given database are skipped,
-- so this stays safe in an ontology-only environment that never applied the recognition migrations.

DO $$
DECLARE
  read_write text[] := ARRAY[
    'recognition_attachments','recognition_adoptions','recognition_data_sets','recognition_data_rows',
    'recognition_data_aliases','recognition_index_builds','recognition_object_instances','recognition_instance_links'
  ];
  writable_state text[] := ARRAY['recognition_tasks'];
  name text;
BEGIN
  FOREACH name IN ARRAY read_write LOOP
    CONTINUE WHEN to_regclass('metaontoos_ontology.' || name) IS NULL;
    EXECUTE format('GRANT SELECT,INSERT ON metaontoos_ontology.%I TO metaontoos_ontology_app', name);
  END LOOP;
  FOREACH name IN ARRAY writable_state LOOP
    CONTINUE WHEN to_regclass('metaontoos_ontology.' || name) IS NULL;
    EXECUTE format('GRANT SELECT,INSERT,UPDATE ON metaontoos_ontology.%I TO metaontoos_ontology_app', name);
  END LOOP;
  -- The derived three must stay write-once even though this file re-grants them.
  FOREACH name IN ARRAY ARRAY['recognition_index_builds','recognition_object_instances','recognition_instance_links'] LOOP
    CONTINUE WHEN to_regclass('metaontoos_ontology.' || name) IS NULL;
    EXECUTE format('REVOKE UPDATE,DELETE ON metaontoos_ontology.%I FROM metaontoos_ontology_app', name);
  END LOOP;
END $$;
