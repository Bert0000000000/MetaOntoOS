-- Outbox for mirroring the ontology model into the semantic kernel.
--
-- The write path commits its own data and an intent in one PostgreSQL transaction, then applies the
-- intent to Neo4j outside that transaction. Comparable platforms do the same thing (DataHub: MCE ->
-- Kafka -> MAE consumer; Atlas: notifications -> kafka-bridge -> Solr; OpenMetadata: change_event ->
-- ChangeEventHandler -> index), and the target architecture's section 5 requires it explicitly:
-- no global ACID transaction across the semantic store, the relational store, object storage and
-- indexes — use in-transaction events, idempotent consumption, checkable receipts and compensation.
--
-- The intent carries no payload. The PostgreSQL snapshot stays authoritative until I1c, so the
-- dispatcher re-reads it and derives the kernel definition at apply time; storing a second copy here
-- would create a third thing that can drift.
--
-- `revision` alone identifies the work, and the operation id handed to the kernel is derived from
-- (workspace, revision), so replaying an intent is a no-op rather than a second model version.

CREATE TABLE IF NOT EXISTS metaontoos_ontology.model_sync_intents (
  workspace_id text NOT NULL REFERENCES metaontoos_ontology.workspaces(id) ON DELETE CASCADE,
  revision bigint NOT NULL CHECK(revision>=0 AND revision<=9007199254740991),
  status text NOT NULL CHECK(status IN ('pending','applied','failed')),
  attempts integer NOT NULL DEFAULT 0 CHECK(attempts>=0),
  last_error text CHECK(last_error IS NULL OR length(last_error)<=500),
  created_at timestamptz NOT NULL DEFAULT now(),
  applied_at timestamptz,
  PRIMARY KEY(workspace_id,revision)
);

CREATE INDEX IF NOT EXISTS model_sync_intents_pending
  ON metaontoos_ontology.model_sync_intents(workspace_id,revision)
  WHERE status='pending';

ALTER TABLE metaontoos_ontology.model_sync_intents ENABLE ROW LEVEL SECURITY;
ALTER TABLE metaontoos_ontology.model_sync_intents FORCE ROW LEVEL SECURITY;
DO $$ BEGIN
  IF NOT EXISTS(SELECT FROM pg_policies WHERE schemaname='metaontoos_ontology' AND tablename='model_sync_intents' AND policyname='workspace_scope') THEN
    CREATE POLICY workspace_scope ON metaontoos_ontology.model_sync_intents TO metaontoos_ontology_app
      USING(workspace_id=current_setting('metaontoos.workspace_id',true))
      WITH CHECK(workspace_id=current_setting('metaontoos.workspace_id',true));
  END IF;
END $$;

REVOKE ALL ON metaontoos_ontology.model_sync_intents FROM PUBLIC,metaontoos_ontology_app;
-- The application enqueues and marks progress; it never rewrites history of an applied intent.
GRANT SELECT,INSERT,UPDATE ON metaontoos_ontology.model_sync_intents TO metaontoos_ontology_app;
