-- Stable logical datasets and immutable acquisition results. Existing file rows stay in place.
CREATE TABLE IF NOT EXISTS metaontoos_data.http_sources (
 workspace_id text NOT NULL REFERENCES metaontoos_ontology.workspaces(id) ON DELETE CASCADE,
 id uuid NOT NULL, revision bigint NOT NULL DEFAULT 0 CHECK(revision>=0),
 creation_request_id uuid NOT NULL, creation_fingerprint text NOT NULL,
 payload jsonb NOT NULL CHECK(jsonb_typeof(payload)='object'),
 created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(workspace_id,id), UNIQUE(workspace_id,creation_request_id)
);
CREATE TABLE IF NOT EXISTS metaontoos_data.integration_datasets (
 workspace_id text NOT NULL, id text NOT NULL CHECK(id ~ '^[a-f0-9]{64}$'),
 source_id uuid NOT NULL, revision bigint NOT NULL DEFAULT 0 CHECK(revision>=0),
 creation_request_id uuid NOT NULL, creation_fingerprint text NOT NULL,
 payload jsonb NOT NULL CHECK(jsonb_typeof(payload)='object'),
 current_run_id uuid, last_query_run_id uuid,
 current_count integer NOT NULL DEFAULT 0 CHECK(current_count>=0), current_columns jsonb NOT NULL DEFAULT '[]',
 created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(workspace_id,id), UNIQUE(workspace_id,creation_request_id),
 FOREIGN KEY(workspace_id,source_id) REFERENCES metaontoos_data.http_sources(workspace_id,id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS metaontoos_data.integration_runs (
 workspace_id text NOT NULL, id uuid NOT NULL, dataset_id text NOT NULL, request_id uuid NOT NULL,
 request_fingerprint text NOT NULL, revision bigint NOT NULL DEFAULT 0 CHECK(revision>=0),
 kind text NOT NULL CHECK(kind IN('sync','query')),
 status text NOT NULL CHECK(status IN('pending','running','succeeded','failed','cancelled','interrupted')),
 actor_id text NOT NULL, source_revision bigint NOT NULL, dataset_revision bigint NOT NULL,
 credential_version bigint, snapshot jsonb NOT NULL, checkpoint jsonb NOT NULL,
 attempt integer NOT NULL DEFAULT 1 CHECK(attempt BETWEEN 1 AND 3),
 page_count integer NOT NULL DEFAULT 0 CHECK(page_count>=0), row_count integer NOT NULL DEFAULT 0 CHECK(row_count>=0),
 total_bytes integer NOT NULL DEFAULT 0 CHECK(total_bytes>=0), response_bytes integer NOT NULL DEFAULT 0 CHECK(response_bytes>=0), elapsed_ms integer NOT NULL DEFAULT 0 CHECK(elapsed_ms>=0), complete boolean NOT NULL DEFAULT false,
 error jsonb, resumable boolean NOT NULL DEFAULT false, cancel_requested boolean NOT NULL DEFAULT false,
 started_at timestamptz NOT NULL DEFAULT now(), finished_at timestamptz,
 lease_owner uuid NOT NULL, lease_until timestamptz NOT NULL, attempt_deadline timestamptz NOT NULL DEFAULT(clock_timestamp()+interval '60 seconds'),
 PRIMARY KEY(workspace_id,id), UNIQUE(workspace_id,request_id),
 FOREIGN KEY(workspace_id,dataset_id) REFERENCES metaontoos_data.integration_datasets(workspace_id,id) ON DELETE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS integration_dataset_one_active_run ON metaontoos_data.integration_runs(workspace_id,dataset_id) WHERE status IN('pending','running');
CREATE INDEX IF NOT EXISTS integration_recent_runs ON metaontoos_data.integration_runs(workspace_id,dataset_id,started_at DESC);
CREATE TABLE IF NOT EXISTS metaontoos_data.integration_run_rows (
 workspace_id text NOT NULL, run_id uuid NOT NULL, row_index integer NOT NULL CHECK(row_index>0),
 values jsonb NOT NULL CHECK(jsonb_typeof(values)='array'), raw_record jsonb NOT NULL, source_key text,
 PRIMARY KEY(workspace_id,run_id,row_index),
 FOREIGN KEY(workspace_id,run_id) REFERENCES metaontoos_data.integration_runs(workspace_id,id) ON DELETE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS integration_unique_source_key ON metaontoos_data.integration_run_rows(workspace_id,run_id,source_key) WHERE source_key IS NOT NULL;
CREATE TABLE IF NOT EXISTS metaontoos_data.file_imports (
 workspace_id text NOT NULL REFERENCES metaontoos_ontology.workspaces(id) ON DELETE CASCADE,
 id uuid NOT NULL, fingerprint text NOT NULL, actor_id text NOT NULL,
 payload jsonb NOT NULL CHECK(jsonb_typeof(payload)='object'), created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(workspace_id,id)
);
CREATE TABLE IF NOT EXISTS metaontoos_data.file_import_files (
 workspace_id text NOT NULL, import_id uuid NOT NULL, file_id uuid NOT NULL,
 name text NOT NULL, sha256 text NOT NULL, dataset_id text NOT NULL,
 bytes bytea NOT NULL, metadata jsonb NOT NULL,
 PRIMARY KEY(workspace_id,import_id,file_id),
 FOREIGN KEY(workspace_id,import_id) REFERENCES metaontoos_data.file_imports(workspace_id,id) ON DELETE CASCADE,
 FOREIGN KEY(workspace_id,dataset_id) REFERENCES metaontoos_ontology.recognition_data_sets(workspace_id,id)
);
DO $$ DECLARE t text; BEGIN
 FOREACH t IN ARRAY ARRAY['http_sources','integration_datasets','integration_runs','integration_run_rows','file_imports','file_import_files'] LOOP
  EXECUTE format('ALTER TABLE metaontoos_data.%I ENABLE ROW LEVEL SECURITY',t);
  EXECUTE format('ALTER TABLE metaontoos_data.%I FORCE ROW LEVEL SECURITY',t);
  IF NOT EXISTS(SELECT FROM pg_policies WHERE schemaname='metaontoos_data' AND tablename=t AND policyname='workspace_scope') THEN
   EXECUTE format('CREATE POLICY workspace_scope ON metaontoos_data.%I TO metaontoos_ontology_app USING(workspace_id=current_setting(''metaontoos.workspace_id'',true) AND EXISTS(SELECT FROM metaontoos_ontology.workspaces w WHERE w.id=workspace_id)) WITH CHECK(workspace_id=current_setting(''metaontoos.workspace_id'',true) AND EXISTS(SELECT FROM metaontoos_ontology.workspaces w WHERE w.id=workspace_id))',t);
  END IF;
  EXECUTE format('REVOKE ALL ON metaontoos_data.%I FROM PUBLIC,metaontoos_ontology_app',t);
  EXECUTE format('GRANT SELECT,INSERT ON metaontoos_data.%I TO metaontoos_ontology_app',t);
 END LOOP;
END $$;
GRANT UPDATE ON metaontoos_data.http_sources,metaontoos_data.integration_datasets,metaontoos_data.integration_runs TO metaontoos_ontology_app;
