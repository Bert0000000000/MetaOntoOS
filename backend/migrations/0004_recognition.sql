-- Private bounded originals. No public Storage or Auth changes.
CREATE TABLE IF NOT EXISTS metaontoos_ontology.recognition_tasks (
  workspace_id text NOT NULL REFERENCES metaontoos_ontology.workspaces(id),
  id text NOT NULL, revision bigint NOT NULL CHECK (revision>=0 AND revision<=9007199254740991),
  payload jsonb NOT NULL, PRIMARY KEY(workspace_id,id)
);
CREATE TABLE IF NOT EXISTS metaontoos_ontology.recognition_attachments (
  workspace_id text NOT NULL, task_id text NOT NULL, id text NOT NULL,
  sha256 text NOT NULL CHECK(length(sha256)=64), original bytea NOT NULL CHECK(octet_length(original)<=8388608),
  PRIMARY KEY(workspace_id,task_id,id), FOREIGN KEY(workspace_id,task_id) REFERENCES metaontoos_ontology.recognition_tasks(workspace_id,id)
);
CREATE TABLE IF NOT EXISTS metaontoos_ontology.recognition_adoptions (
  workspace_id text NOT NULL, task_id text NOT NULL, request_id text NOT NULL,
  payload_hash text NOT NULL, result jsonb NOT NULL,
  PRIMARY KEY(workspace_id,task_id,request_id), FOREIGN KEY(workspace_id,task_id) REFERENCES metaontoos_ontology.recognition_tasks(workspace_id,id)
);
DO $$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['recognition_tasks','recognition_attachments','recognition_adoptions'] LOOP
    EXECUTE format('ALTER TABLE metaontoos_ontology.%I ENABLE ROW LEVEL SECURITY',t);
    EXECUTE format('ALTER TABLE metaontoos_ontology.%I FORCE ROW LEVEL SECURITY',t);
    IF NOT EXISTS(SELECT FROM pg_policies WHERE schemaname='metaontoos_ontology' AND tablename=t AND policyname='workspace_scope') THEN
      EXECUTE format('CREATE POLICY workspace_scope ON metaontoos_ontology.%I TO metaontoos_ontology_app USING (workspace_id=current_setting(''metaontoos.workspace_id'',true) AND EXISTS(SELECT FROM metaontoos_ontology.workspaces w WHERE w.id=workspace_id)) WITH CHECK (workspace_id=current_setting(''metaontoos.workspace_id'',true) AND EXISTS(SELECT FROM metaontoos_ontology.workspaces w WHERE w.id=workspace_id))',t);
    END IF;
  END LOOP;
END $$;
REVOKE ALL ON metaontoos_ontology.recognition_tasks,metaontoos_ontology.recognition_attachments,metaontoos_ontology.recognition_adoptions FROM PUBLIC,metaontoos_ontology_app;
GRANT SELECT,INSERT,UPDATE ON metaontoos_ontology.recognition_tasks TO metaontoos_ontology_app;
-- Original bytes and adoption receipts are immutable to the runtime role.
GRANT SELECT,INSERT ON metaontoos_ontology.recognition_attachments,metaontoos_ontology.recognition_adoptions TO metaontoos_ontology_app;
