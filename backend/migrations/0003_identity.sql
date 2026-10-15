CREATE SCHEMA IF NOT EXISTS metaontoos_identity;
CREATE TABLE IF NOT EXISTS metaontoos_identity.accounts (
  workspace_id text NOT NULL REFERENCES metaontoos_shared.workspaces(id),
  id text NOT NULL CHECK(length(id) BETWEEN 1 AND 100),
  principal_id text NOT NULL CHECK(length(principal_id) BETWEEN 1 AND 100),
  email text NOT NULL CHECK(email=lower(btrim(email)) AND length(email) BETWEEN 3 AND 254),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY(workspace_id,id), UNIQUE(workspace_id,principal_id), UNIQUE(workspace_id,email)
);
CREATE TABLE IF NOT EXISTS metaontoos_identity.sessions (
  workspace_id text NOT NULL,
  id text NOT NULL,
  account_id text NOT NULL,
  cookie_digest text NOT NULL CHECK(cookie_digest ~ '^[a-f0-9]{64}$'),
  envelope text NOT NULL,
  provider_expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL,
  expires_at timestamptz NOT NULL,
  revoked_at timestamptz,
  PRIMARY KEY(workspace_id,id), UNIQUE(cookie_digest),
  FOREIGN KEY(workspace_id,account_id) REFERENCES metaontoos_identity.accounts(workspace_id,id),
  CHECK(expires_at>created_at)
);
CREATE INDEX IF NOT EXISTS identity_sessions_account ON metaontoos_identity.sessions(workspace_id,account_id);
DO $$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['accounts','sessions'] LOOP
    EXECUTE format('ALTER TABLE metaontoos_identity.%I ENABLE ROW LEVEL SECURITY',t);
    EXECUTE format('ALTER TABLE metaontoos_identity.%I FORCE ROW LEVEL SECURITY',t);
    IF NOT EXISTS(SELECT FROM pg_policies WHERE schemaname='metaontoos_identity' AND tablename=t AND policyname='workspace_scope') THEN
      EXECUTE format('CREATE POLICY workspace_scope ON metaontoos_identity.%I TO metaontoos_ontology_app USING (workspace_id=current_setting(''metaontoos.workspace_id'',true) AND EXISTS(SELECT FROM metaontoos_shared.workspaces w WHERE w.id=workspace_id AND w.operator_id=current_setting(''metaontoos.operator_id'',true))) WITH CHECK (workspace_id=current_setting(''metaontoos.workspace_id'',true) AND EXISTS(SELECT FROM metaontoos_shared.workspaces w WHERE w.id=workspace_id AND w.operator_id=current_setting(''metaontoos.operator_id'',true)))',t);
    END IF;
  END LOOP;
END $$;
REVOKE ALL ON SCHEMA metaontoos_identity FROM PUBLIC;
GRANT USAGE ON SCHEMA metaontoos_identity TO metaontoos_ontology_app;
REVOKE ALL ON ALL TABLES IN SCHEMA metaontoos_identity FROM PUBLIC,metaontoos_ontology_app;
GRANT SELECT,INSERT ON metaontoos_identity.accounts TO metaontoos_ontology_app;
GRANT SELECT,INSERT,UPDATE ON metaontoos_identity.sessions TO metaontoos_ontology_app;
