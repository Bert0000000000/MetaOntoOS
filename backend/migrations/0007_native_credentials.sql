CREATE TABLE IF NOT EXISTS metaontoos_personal_ai.native_credentials (
 workspace_id text NOT NULL, account_id text NOT NULL,
 domain text NOT NULL CHECK(domain IN ('reference','record')),
 reference text NOT NULL CHECK(length(reference) BETWEEN 1 AND 256),
 version bigint NOT NULL CHECK(version>0), envelope text,
 PRIMARY KEY(workspace_id,account_id,domain,reference,version),
 FOREIGN KEY(workspace_id,account_id) REFERENCES metaontoos_identity.accounts(workspace_id,id),
 CHECK((domain='reference' AND reference ~ '^[A-Za-z_][A-Za-z0-9_]*$') OR (domain='record' AND reference ~ '^[a-z][a-z0-9-]*/[a-z][a-z0-9-]*$')),
 CHECK(envelope IS NULL OR length(envelope) BETWEEN 1 AND 100000)
);
ALTER TABLE metaontoos_personal_ai.native_credentials ENABLE ROW LEVEL SECURITY;
ALTER TABLE metaontoos_personal_ai.native_credentials FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS account_scope ON metaontoos_personal_ai.native_credentials;
CREATE POLICY account_scope ON metaontoos_personal_ai.native_credentials TO metaontoos_ontology_app
 USING (workspace_id=current_setting('metaontoos.workspace_id',true) AND account_id=current_setting('metaontoos.account_id',true) AND EXISTS(SELECT FROM metaontoos_identity.accounts a WHERE a.workspace_id=native_credentials.workspace_id AND a.id=native_credentials.account_id))
 WITH CHECK (workspace_id=current_setting('metaontoos.workspace_id',true) AND account_id=current_setting('metaontoos.account_id',true) AND EXISTS(SELECT FROM metaontoos_identity.accounts a WHERE a.workspace_id=native_credentials.workspace_id AND a.id=native_credentials.account_id));
REVOKE ALL ON metaontoos_personal_ai.native_credentials FROM PUBLIC,metaontoos_ontology_app;
GRANT SELECT,INSERT ON metaontoos_personal_ai.native_credentials TO metaontoos_ontology_app;
