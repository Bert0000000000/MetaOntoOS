-- Published data services: immutable contract versions, registered consumers and invocation evidence.
--
-- A data service is a read-only contract over an existing asset/dataset, a metric definition or a
-- saved compute definition. The contract names the source, the columns that may be returned and a
-- row cap; it never contains caller SQL or a free-form expression. Publishing freezes the current
-- revision into `data_service_versions` (append-only, even a table owner cannot rewrite it). Each
-- invocation records the contract revision/digest, the source digest, row count, masked columns and
-- the bounded result so a repeated (service, consumer, request) returns the same outcome without
-- counting against the quota twice.
--
-- `quota_per_hour = 0` means "no hourly quota"; any positive value is an inclusive cap on successful
-- invocations in the trailing 60 minutes.
--
-- Rollback (manifest behaviour only; invocation evidence is intentionally not archived):
--   REVOKE ALL ON metaontoos_data.data_service_invocations FROM metaontoos_ontology_app;
--   REVOKE ALL ON metaontoos_data.data_service_consumers FROM metaontoos_ontology_app;
--   REVOKE ALL ON metaontoos_data.data_service_versions FROM metaontoos_ontology_app;
--   REVOKE ALL ON metaontoos_data.data_services FROM metaontoos_ontology_app;
--   DROP TRIGGER IF EXISTS data_service_versions_immutable ON metaontoos_data.data_service_versions;
--   DROP FUNCTION IF EXISTS metaontoos_data.reject_data_service_version_mutation();
--   DROP TABLE IF EXISTS metaontoos_data.data_service_invocations;
--   DROP TABLE IF EXISTS metaontoos_data.data_service_consumers;
--   DROP TABLE IF EXISTS metaontoos_data.data_service_versions;
--   DROP TABLE IF EXISTS metaontoos_data.data_services;

CREATE TABLE IF NOT EXISTS metaontoos_data.data_services (
  workspace_id text NOT NULL REFERENCES metaontoos_ontology.workspaces(id) ON DELETE CASCADE,
  id uuid NOT NULL,
  name text NOT NULL CHECK(length(name) BETWEEN 1 AND 120),
  revision integer NOT NULL CHECK(revision >= 1),
  definition jsonb NOT NULL CHECK(jsonb_typeof(definition) = 'object'),
  digest text NOT NULL CHECK(digest ~ '^[a-f0-9]{64}$'),
  status text NOT NULL CHECK(status IN ('draft','published','retired')),
  created_by text NOT NULL CHECK(length(created_by) BETWEEN 1 AND 200),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  published_at timestamptz NULL,
  PRIMARY KEY(workspace_id, id)
);
CREATE INDEX IF NOT EXISTS data_services_recent
  ON metaontoos_data.data_services(workspace_id, updated_at DESC, id);

-- Append-only published contracts. There are deliberately no UPDATE/DELETE privileges for the
-- runtime role, and the trigger rejects mutation even for a role that owns the table.
CREATE TABLE IF NOT EXISTS metaontoos_data.data_service_versions (
  workspace_id text NOT NULL,
  service_id uuid NOT NULL,
  revision integer NOT NULL CHECK(revision >= 1),
  definition jsonb NOT NULL CHECK(jsonb_typeof(definition) = 'object'),
  digest text NOT NULL CHECK(digest ~ '^[a-f0-9]{64}$'),
  created_by text NOT NULL CHECK(length(created_by) BETWEEN 1 AND 200),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(workspace_id, service_id, revision),
  FOREIGN KEY(workspace_id, service_id)
    REFERENCES metaontoos_data.data_services(workspace_id, id) ON DELETE RESTRICT
);
CREATE INDEX IF NOT EXISTS data_service_versions_recent
  ON metaontoos_data.data_service_versions(workspace_id, service_id, revision DESC);

CREATE OR REPLACE FUNCTION metaontoos_data.reject_data_service_version_mutation()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'data_service_versions is append-only' USING ERRCODE = '55000';
END $$;
DROP TRIGGER IF EXISTS data_service_versions_immutable ON metaontoos_data.data_service_versions;
CREATE TRIGGER data_service_versions_immutable
  BEFORE UPDATE OR DELETE ON metaontoos_data.data_service_versions
  FOR EACH ROW EXECUTE FUNCTION metaontoos_data.reject_data_service_version_mutation();

CREATE TABLE IF NOT EXISTS metaontoos_data.data_service_consumers (
  workspace_id text NOT NULL,
  service_id uuid NOT NULL,
  consumer_id text NOT NULL CHECK(length(consumer_id) BETWEEN 1 AND 200),
  label text NOT NULL DEFAULT '' CHECK(length(label) <= 120),
  status text NOT NULL CHECK(status IN ('pending','active','revoked')),
  quota_per_hour integer NOT NULL DEFAULT 0 CHECK(quota_per_hour BETWEEN 0 AND 1000000),
  created_by text NOT NULL CHECK(length(created_by) BETWEEN 1 AND 200),
  created_at timestamptz NOT NULL DEFAULT now(),
  approved_by text NULL CHECK(approved_by IS NULL OR length(approved_by) BETWEEN 1 AND 200),
  approved_at timestamptz NULL,
  PRIMARY KEY(workspace_id, service_id, consumer_id),
  FOREIGN KEY(workspace_id, service_id)
    REFERENCES metaontoos_data.data_services(workspace_id, id) ON DELETE RESTRICT
);
CREATE INDEX IF NOT EXISTS data_service_consumers_status
  ON metaontoos_data.data_service_consumers(workspace_id, service_id, status);

CREATE TABLE IF NOT EXISTS metaontoos_data.data_service_invocations (
  workspace_id text NOT NULL,
  id uuid NOT NULL,
  service_id uuid NOT NULL,
  service_revision integer NOT NULL CHECK(service_revision >= 1),
  consumer_id text NOT NULL CHECK(length(consumer_id) BETWEEN 1 AND 200),
  request_id text NOT NULL CHECK(length(request_id) BETWEEN 1 AND 200),
  at timestamptz NOT NULL DEFAULT now(),
  status text NOT NULL CHECK(status IN ('succeeded','failed','denied','quota_exceeded')),
  row_count integer NULL CHECK(row_count IS NULL OR row_count >= 0),
  duration_ms integer NOT NULL CHECK(duration_ms >= 0),
  error_code text NULL CHECK(error_code IS NULL OR length(error_code) BETWEEN 1 AND 80),
  evidence jsonb NOT NULL DEFAULT '{}'::jsonb CHECK(jsonb_typeof(evidence) = 'object'),
  PRIMARY KEY(workspace_id, id),
  FOREIGN KEY(workspace_id, service_id)
    REFERENCES metaontoos_data.data_services(workspace_id, id) ON DELETE RESTRICT
);
-- One request id per (service, consumer) is the same invocation, even across concurrent callers.
CREATE UNIQUE INDEX IF NOT EXISTS data_service_invocations_request
  ON metaontoos_data.data_service_invocations(workspace_id, service_id, consumer_id, request_id);
CREATE INDEX IF NOT EXISTS data_service_invocations_recent
  ON metaontoos_data.data_service_invocations(workspace_id, service_id, at DESC, id);

ALTER TABLE metaontoos_data.data_services ENABLE ROW LEVEL SECURITY;
ALTER TABLE metaontoos_data.data_services FORCE ROW LEVEL SECURITY;
DO $$ BEGIN
  IF NOT EXISTS(SELECT FROM pg_policies WHERE schemaname='metaontoos_data' AND tablename='data_services' AND policyname='workspace_scope') THEN
    CREATE POLICY workspace_scope ON metaontoos_data.data_services TO metaontoos_ontology_app
      USING(workspace_id = current_setting('metaontoos.workspace_id', true))
      WITH CHECK(workspace_id = current_setting('metaontoos.workspace_id', true));
  END IF;
END $$;

ALTER TABLE metaontoos_data.data_service_versions ENABLE ROW LEVEL SECURITY;
ALTER TABLE metaontoos_data.data_service_versions FORCE ROW LEVEL SECURITY;
DO $$ BEGIN
  IF NOT EXISTS(SELECT FROM pg_policies WHERE schemaname='metaontoos_data' AND tablename='data_service_versions' AND policyname='workspace_scope') THEN
    CREATE POLICY workspace_scope ON metaontoos_data.data_service_versions TO metaontoos_ontology_app
      USING(workspace_id = current_setting('metaontoos.workspace_id', true))
      WITH CHECK(workspace_id = current_setting('metaontoos.workspace_id', true));
  END IF;
END $$;

ALTER TABLE metaontoos_data.data_service_consumers ENABLE ROW LEVEL SECURITY;
ALTER TABLE metaontoos_data.data_service_consumers FORCE ROW LEVEL SECURITY;
DO $$ BEGIN
  IF NOT EXISTS(SELECT FROM pg_policies WHERE schemaname='metaontoos_data' AND tablename='data_service_consumers' AND policyname='workspace_scope') THEN
    CREATE POLICY workspace_scope ON metaontoos_data.data_service_consumers TO metaontoos_ontology_app
      USING(workspace_id = current_setting('metaontoos.workspace_id', true))
      WITH CHECK(workspace_id = current_setting('metaontoos.workspace_id', true));
  END IF;
END $$;

ALTER TABLE metaontoos_data.data_service_invocations ENABLE ROW LEVEL SECURITY;
ALTER TABLE metaontoos_data.data_service_invocations FORCE ROW LEVEL SECURITY;
DO $$ BEGIN
  IF NOT EXISTS(SELECT FROM pg_policies WHERE schemaname='metaontoos_data' AND tablename='data_service_invocations' AND policyname='workspace_scope') THEN
    CREATE POLICY workspace_scope ON metaontoos_data.data_service_invocations TO metaontoos_ontology_app
      USING(workspace_id = current_setting('metaontoos.workspace_id', true))
      WITH CHECK(workspace_id = current_setting('metaontoos.workspace_id', true));
  END IF;
END $$;

REVOKE ALL ON metaontoos_data.data_services FROM PUBLIC, metaontoos_ontology_app;
GRANT SELECT, INSERT, UPDATE ON metaontoos_data.data_services TO metaontoos_ontology_app;
REVOKE ALL ON metaontoos_data.data_service_versions FROM PUBLIC, metaontoos_ontology_app;
GRANT SELECT, INSERT ON metaontoos_data.data_service_versions TO metaontoos_ontology_app;
REVOKE ALL ON metaontoos_data.data_service_consumers FROM PUBLIC, metaontoos_ontology_app;
GRANT SELECT, INSERT, UPDATE ON metaontoos_data.data_service_consumers TO metaontoos_ontology_app;
REVOKE ALL ON metaontoos_data.data_service_invocations FROM PUBLIC, metaontoos_ontology_app;
GRANT SELECT, INSERT, UPDATE ON metaontoos_data.data_service_invocations TO metaontoos_ontology_app;
