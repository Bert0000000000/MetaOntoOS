-- Durable Team Lead run snapshots plus an append-only event ledger.
CREATE TABLE IF NOT EXISTS metaontoos_ai.runs (
 workspace_id text NOT NULL,
 id uuid NOT NULL,
 actor_id text NOT NULL CHECK(length(actor_id) BETWEEN 1 AND 200),
 host_id text NOT NULL CHECK(length(host_id) BETWEEN 1 AND 200),
 session_id text NOT NULL CHECK(length(session_id) BETWEEN 1 AND 200),
 team_id text CHECK(team_id IS NULL OR length(team_id) BETWEEN 1 AND 200),
 objective text NOT NULL CHECK(length(objective)<=4000),
 status text NOT NULL CHECK(status IN ('running','waiting','completed','failed','cancelled','unknown')),
 started_at text NOT NULL,
 updated_at text NOT NULL,
 ended_at text,
 latest_event_seq bigint NOT NULL CHECK(latest_event_seq>=0),
 record jsonb NOT NULL CHECK(octet_length(record::text)<=1048576),
 PRIMARY KEY(workspace_id,id),
 UNIQUE(workspace_id,host_id,session_id)
);
CREATE INDEX IF NOT EXISTS runs_updated ON metaontoos_ai.runs(workspace_id,updated_at,id);

CREATE TABLE IF NOT EXISTS metaontoos_ai.run_events (
 workspace_id text NOT NULL,
 run_id uuid NOT NULL,
 seq bigint NOT NULL CHECK(seq>=1),
 event_id uuid NOT NULL,
 kind text NOT NULL CHECK(length(kind) BETWEEN 1 AND 80),
 at text NOT NULL,
 payload jsonb NOT NULL CHECK(octet_length(payload::text)<=262144),
 PRIMARY KEY(workspace_id,run_id,seq),
 UNIQUE(workspace_id,event_id),
 FOREIGN KEY(workspace_id,run_id) REFERENCES metaontoos_ai.runs(workspace_id,id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS run_events_run_seq ON metaontoos_ai.run_events(workspace_id,run_id,seq);

ALTER TABLE metaontoos_ai.runs ENABLE ROW LEVEL SECURITY;
ALTER TABLE metaontoos_ai.runs FORCE ROW LEVEL SECURITY;
ALTER TABLE metaontoos_ai.run_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE metaontoos_ai.run_events FORCE ROW LEVEL SECURITY;
DO $$ BEGIN
 IF NOT EXISTS(SELECT FROM pg_policies WHERE schemaname='metaontoos_ai' AND tablename='runs' AND policyname='workspace_scope') THEN
  CREATE POLICY workspace_scope ON metaontoos_ai.runs TO metaontoos_ontology_app
   USING(workspace_id=current_setting('metaontoos.workspace_id',true) AND EXISTS(SELECT FROM metaontoos_shared.workspaces w WHERE w.id=workspace_id AND w.operator_id=current_setting('metaontoos.operator_id',true)))
   WITH CHECK(workspace_id=current_setting('metaontoos.workspace_id',true) AND EXISTS(SELECT FROM metaontoos_shared.workspaces w WHERE w.id=workspace_id AND w.operator_id=current_setting('metaontoos.operator_id',true)));
 END IF;
 IF NOT EXISTS(SELECT FROM pg_policies WHERE schemaname='metaontoos_ai' AND tablename='run_events' AND policyname='workspace_scope') THEN
  CREATE POLICY workspace_scope ON metaontoos_ai.run_events TO metaontoos_ontology_app
   USING(workspace_id=current_setting('metaontoos.workspace_id',true) AND EXISTS(SELECT FROM metaontoos_shared.workspaces w WHERE w.id=workspace_id AND w.operator_id=current_setting('metaontoos.operator_id',true)))
   WITH CHECK(workspace_id=current_setting('metaontoos.workspace_id',true) AND EXISTS(SELECT FROM metaontoos_shared.workspaces w WHERE w.id=workspace_id AND w.operator_id=current_setting('metaontoos.operator_id',true)));
 END IF;
END $$;
REVOKE ALL ON metaontoos_ai.runs FROM PUBLIC,metaontoos_ontology_app;
REVOKE ALL ON metaontoos_ai.run_events FROM PUBLIC,metaontoos_ontology_app;
GRANT SELECT,INSERT,UPDATE ON metaontoos_ai.runs TO metaontoos_ontology_app;
GRANT SELECT,INSERT ON metaontoos_ai.run_events TO metaontoos_ontology_app;
