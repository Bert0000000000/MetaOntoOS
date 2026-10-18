-- Upload retries carry a caller request id so a lost response cannot duplicate a task.
ALTER TABLE metaontoos_ontology.recognition_tasks ADD COLUMN IF NOT EXISTS request_id text;
ALTER TABLE metaontoos_ontology.recognition_tasks ADD COLUMN IF NOT EXISTS request_fingerprint text;
CREATE UNIQUE INDEX IF NOT EXISTS recognition_tasks_request ON metaontoos_ontology.recognition_tasks(workspace_id,request_id);
