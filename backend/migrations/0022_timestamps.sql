-- Unify timestamp columns on `timestamptz`.
--
-- `metaontoos_data`, `metaontoos_identity` and `metaontoos_ontology` already store real timestamps.
-- `metaontoos_ai` and `metaontoos_shared` still store ISO-8601 text, which cannot be compared,
-- range-scanned or indexed as a point in time: `text` ordering only happens to work while every
-- value carries the same `Z` suffix and the same precision.
--
-- Each column is converted only when it is still `text`, so this file is safe to re-run and safe on
-- a database where a given table was never created (the runner order differs per entry point).
-- Before converting, every existing value must already be an ISO-8601 instant with an explicit
-- offset: `text::timestamptz` would otherwise either fail mid-migration or silently reinterpret a
-- local wall-clock time as UTC. A non-conforming column raises and aborts the whole migration,
-- which is the intended behaviour — repairing such data is a business decision, not a migration.
--
-- Reads go through drizzle, which returns `timestamptz` in PostgreSQL's text form
-- (`2026-10-15 05:48:35.959614+00`), not ISO. View builders normalise with `new Date(value)
-- .toISOString()` exactly as `data/repository.ts` already does. Writes still pass ISO strings;
-- PostgreSQL parses those directly.

DO $$
DECLARE
  targets text[] := ARRAY[
    'metaontoos_ai.changes.at',
    'metaontoos_ai.model_calls.created_at',
    'metaontoos_ai.resources.created_at',
    'metaontoos_ai.resources.updated_at',
    'metaontoos_ai.run_events.at',
    'metaontoos_ai.runs.ended_at',
    'metaontoos_ai.runs.started_at',
    'metaontoos_ai.runs.updated_at',
    'metaontoos_ai.versions.at',
    'metaontoos_ai.employee_native_bindings.created_at',
    'metaontoos_ai.employee_native_bindings.updated_at',
    'metaontoos_shared.history.at'
  ];
  iso_pattern constant text := '^[0-9]{4}-[0-9]{2}-[0-9]{2}[T ][0-9]{2}:[0-9]{2}:[0-9]{2}(\.[0-9]+)?(Z|[+-][0-9]{2}(:?[0-9]{2})?)$';
  item text;
  target_schema text;
  target_table text;
  target_column text;
  existing_type text;
  bad_rows bigint;
BEGIN
  FOREACH item IN ARRAY targets LOOP
    target_schema := split_part(item, '.', 1);
    target_table := split_part(item, '.', 2);
    target_column := split_part(item, '.', 3);

    CONTINUE WHEN to_regclass(target_schema || '.' || target_table) IS NULL;

    SELECT c.data_type INTO existing_type
      FROM information_schema.columns c
     WHERE c.table_schema = target_schema
       AND c.table_name = target_table
       AND c.column_name = target_column;

    CONTINUE WHEN existing_type IS DISTINCT FROM 'text';

    EXECUTE format('SELECT count(*) FROM %I.%I WHERE %I IS NOT NULL AND %I !~ %L',
                   target_schema, target_table, target_column, target_column, iso_pattern)
       INTO bad_rows;

    IF bad_rows > 0 THEN
      RAISE EXCEPTION 'timestamps_not_iso: % has % value(s) without an ISO-8601 offset; normalise them before converting', item, bad_rows;
    END IF;

    EXECUTE format('ALTER TABLE %I.%I ALTER COLUMN %I TYPE timestamptz USING %I::timestamptz',
                   target_schema, target_table, target_column, target_column);
    RAISE NOTICE 'timestamp converted: %', item;
  END LOOP;
END $$;
