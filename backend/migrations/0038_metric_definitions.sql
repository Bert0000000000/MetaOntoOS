-- Versioned metric definitions (measure/dimension/filter/optional grain).
--
-- A metric is a declarative aggregation over one existing asset or integration dataset. The
-- definition JSON names measures, dimensions, base filters and an optional time grain; it never
-- contains SQL or a free-form expression. Every revision is appended to an immutable version table
-- so a query can pin a historical revision, two revisions can be diffed, and consistency between
-- two revisions can be checked without rewriting history.
--
-- Rollback (manifest behaviour only):
--   REVOKE ALL ON metaontoos_data.metric_definition_versions FROM metaontoos_ontology_app;
--   REVOKE ALL ON metaontoos_data.metric_definitions FROM metaontoos_ontology_app;
--   DROP TRIGGER IF EXISTS metric_definition_versions_immutable ON metaontoos_data.metric_definition_versions;
--   DROP TABLE IF EXISTS metaontoos_data.metric_definition_versions;
--   DROP TABLE IF EXISTS metaontoos_data.metric_definitions;
--   DROP FUNCTION IF EXISTS metaontoos_data.reject_metric_version_mutation();

CREATE TABLE IF NOT EXISTS metaontoos_data.metric_definitions (
  workspace_id text NOT NULL REFERENCES metaontoos_ontology.workspaces(id) ON DELETE CASCADE,
  id uuid NOT NULL,
  name text NOT NULL CHECK(length(name) BETWEEN 1 AND 120),
  revision integer NOT NULL CHECK(revision >= 1),
  definition jsonb NOT NULL CHECK(jsonb_typeof(definition) = 'object'),
  digest text NOT NULL CHECK(digest ~ '^[a-f0-9]{64}$'),
  status text NOT NULL CHECK(status IN ('active','disabled')),
  created_by text NOT NULL CHECK(length(created_by) BETWEEN 1 AND 200),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(workspace_id, id)
);
CREATE INDEX IF NOT EXISTS metric_definitions_recent
  ON metaontoos_data.metric_definitions(workspace_id, updated_at DESC, id);

-- Append-only revision history. There are deliberately no UPDATE/DELETE privileges for the
-- runtime role, and the trigger rejects mutation even for a role that owns the table.
CREATE TABLE IF NOT EXISTS metaontoos_data.metric_definition_versions (
  workspace_id text NOT NULL,
  definition_id uuid NOT NULL,
  revision integer NOT NULL CHECK(revision >= 1),
  definition jsonb NOT NULL CHECK(jsonb_typeof(definition) = 'object'),
  digest text NOT NULL CHECK(digest ~ '^[a-f0-9]{64}$'),
  created_by text NOT NULL CHECK(length(created_by) BETWEEN 1 AND 200),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(workspace_id, definition_id, revision),
  FOREIGN KEY(workspace_id, definition_id)
    REFERENCES metaontoos_data.metric_definitions(workspace_id, id) ON DELETE RESTRICT
);
CREATE INDEX IF NOT EXISTS metric_definition_versions_recent
  ON metaontoos_data.metric_definition_versions(workspace_id, definition_id, revision DESC);

CREATE OR REPLACE FUNCTION metaontoos_data.reject_metric_version_mutation()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'metric_definition_versions is append-only' USING ERRCODE = '55000';
END $$;
DROP TRIGGER IF EXISTS metric_definition_versions_immutable ON metaontoos_data.metric_definition_versions;
CREATE TRIGGER metric_definition_versions_immutable
  BEFORE UPDATE OR DELETE ON metaontoos_data.metric_definition_versions
  FOR EACH ROW EXECUTE FUNCTION metaontoos_data.reject_metric_version_mutation();

ALTER TABLE metaontoos_data.metric_definitions ENABLE ROW LEVEL SECURITY;
ALTER TABLE metaontoos_data.metric_definitions FORCE ROW LEVEL SECURITY;
DO $$ BEGIN
  IF NOT EXISTS(SELECT FROM pg_policies WHERE schemaname='metaontoos_data' AND tablename='metric_definitions' AND policyname='workspace_scope') THEN
    CREATE POLICY workspace_scope ON metaontoos_data.metric_definitions TO metaontoos_ontology_app
      USING(workspace_id = current_setting('metaontoos.workspace_id', true))
      WITH CHECK(workspace_id = current_setting('metaontoos.workspace_id', true));
  END IF;
END $$;

ALTER TABLE metaontoos_data.metric_definition_versions ENABLE ROW LEVEL SECURITY;
ALTER TABLE metaontoos_data.metric_definition_versions FORCE ROW LEVEL SECURITY;
DO $$ BEGIN
  IF NOT EXISTS(SELECT FROM pg_policies WHERE schemaname='metaontoos_data' AND tablename='metric_definition_versions' AND policyname='workspace_scope') THEN
    CREATE POLICY workspace_scope ON metaontoos_data.metric_definition_versions TO metaontoos_ontology_app
      USING(workspace_id = current_setting('metaontoos.workspace_id', true))
      WITH CHECK(workspace_id = current_setting('metaontoos.workspace_id', true));
  END IF;
END $$;

REVOKE ALL ON metaontoos_data.metric_definitions FROM PUBLIC, metaontoos_ontology_app;
GRANT SELECT, INSERT, UPDATE ON metaontoos_data.metric_definitions TO metaontoos_ontology_app;
REVOKE ALL ON metaontoos_data.metric_definition_versions FROM PUBLIC, metaontoos_ontology_app;
GRANT SELECT, INSERT ON metaontoos_data.metric_definition_versions TO metaontoos_ontology_app;
