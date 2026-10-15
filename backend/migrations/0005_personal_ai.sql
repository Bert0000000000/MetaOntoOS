CREATE SCHEMA IF NOT EXISTS metaontoos_personal_ai;
CREATE TABLE IF NOT EXISTS metaontoos_personal_ai.configs (
 workspace_id text NOT NULL, account_id text NOT NULL,
 revision bigint NOT NULL CHECK(revision>=0), state jsonb NOT NULL,
 PRIMARY KEY(workspace_id,account_id),
 FOREIGN KEY(workspace_id,account_id) REFERENCES metaontoos_identity.accounts(workspace_id,id),
 CHECK(jsonb_typeof(state)='object' AND (state->>'revision')::bigint=revision)
);
CREATE TABLE IF NOT EXISTS metaontoos_personal_ai.secrets (
 workspace_id text NOT NULL, account_id text NOT NULL, provider_id text NOT NULL,
 version bigint NOT NULL CHECK(version>0), envelope text NOT NULL,
 PRIMARY KEY(workspace_id,account_id,provider_id,version),
 FOREIGN KEY(workspace_id,account_id) REFERENCES metaontoos_identity.accounts(workspace_id,id),
 CHECK(provider_id ~ '^[A-Za-z0-9][A-Za-z0-9_-]{0,79}$')
);
DO $$ DECLARE t text; predicate text; BEGIN
 FOREACH t IN ARRAY ARRAY['configs','secrets'] LOOP
  EXECUTE format('ALTER TABLE metaontoos_personal_ai.%I ENABLE ROW LEVEL SECURITY',t);
  EXECUTE format('ALTER TABLE metaontoos_personal_ai.%I FORCE ROW LEVEL SECURITY',t);
  predicate=format('workspace_id=current_setting(''metaontoos.workspace_id'',true) AND account_id=current_setting(''metaontoos.account_id'',true) AND EXISTS(SELECT FROM metaontoos_identity.accounts a WHERE a.workspace_id=%1$I.workspace_id AND a.id=%1$I.account_id)',t);
  IF NOT EXISTS(SELECT FROM pg_policies WHERE schemaname='metaontoos_personal_ai' AND tablename=t AND policyname='account_scope') THEN
   EXECUTE format('CREATE POLICY account_scope ON metaontoos_personal_ai.%1$I TO metaontoos_ontology_app USING (%2$s) WITH CHECK (%2$s)',t,predicate);
  ELSE
   EXECUTE format('ALTER POLICY account_scope ON metaontoos_personal_ai.%1$I TO metaontoos_ontology_app USING (%2$s) WITH CHECK (%2$s)',t,predicate);
  END IF;
 END LOOP;
END $$;
REVOKE ALL ON SCHEMA metaontoos_personal_ai FROM PUBLIC;
GRANT USAGE ON SCHEMA metaontoos_personal_ai TO metaontoos_ontology_app;
REVOKE ALL ON ALL TABLES IN SCHEMA metaontoos_personal_ai FROM PUBLIC,metaontoos_ontology_app;
GRANT SELECT,INSERT,UPDATE ON metaontoos_personal_ai.configs TO metaontoos_ontology_app;
GRANT SELECT,INSERT ON metaontoos_personal_ai.secrets TO metaontoos_ontology_app;
