-- Derived tables are rebuilt wholesale, never edited in place.
--
-- `recognition_object_instances`, `recognition_instance_links` and `recognition_index_builds` are
-- projections of authoritative rows in `recognition_data_rows` and the ontology definition. The
-- runtime only ever inserts a whole new generation (`insert ... on conflict do nothing`) and reads
-- `max(generation)`; nothing in `recognition/instance-index.ts` updates or deletes a single row.
-- Revoking UPDATE/DELETE turns that convention into a database guarantee, so a stray repair
-- statement cannot silently diverge a projection from its source.
--
-- Consequence, and the reason DELETE goes too: purging a superseded generation is a maintenance
-- operation that runs as the table owner, not something the application can do on its own.
--
-- `0013_recognition_instance_indexes.sql` already declared SELECT,INSERT for this role. The grant is
-- repeated here because privileges drift: a role recreated after 0013 ran comes back with nothing,
-- which is the state this file repairs. On a database where that grant is intact, only the revoke
-- changes anything.
--
-- Skipped when the tables are absent, so the runner order stays irrelevant. Safe to re-run.

DO $$ BEGIN
  IF to_regclass('metaontoos_ontology.recognition_index_builds') IS NULL THEN
    RAISE NOTICE 'derived table privileges skipped: recognition index tables not present yet';
    RETURN;
  END IF;

  REVOKE UPDATE, DELETE ON
    metaontoos_ontology.recognition_index_builds,
    metaontoos_ontology.recognition_object_instances,
    metaontoos_ontology.recognition_instance_links
  FROM metaontoos_ontology_app;

  GRANT SELECT, INSERT ON
    metaontoos_ontology.recognition_index_builds,
    metaontoos_ontology.recognition_object_instances,
    metaontoos_ontology.recognition_instance_links
  TO metaontoos_ontology_app;
END $$;
