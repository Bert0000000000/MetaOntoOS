-- Knowledge base contract: extraction results reach the ontology only through human review.
--
-- The chain is documents -> chunks -> embeddings -> candidates -> review -> promotions. Anything
-- produced by a model lands in `candidates`; only a promotion receipt represents a confirmed
-- decision, and even that does not write the ontology itself (ADR 0017 requires platform semantic
-- validation at every write entrance).
--
-- Embeddings are derived data: they carry the model, dimension, metric, chunking and index version
-- so a re-embed can be recognised and rebuilt wholesale. The application role therefore never gets
-- UPDATE or DELETE on them, matching the recognition index tables.
--
-- The vector dimension is deliberately not pinned in the column type. Choosing it is a product
-- decision tied to an embedding model that has not been selected, and a typmod cannot be widened
-- later without a rewrite. `dimension` is stored beside the vector and a CHECK keeps them equal;
-- the ANN index (which does need a fixed dimension) is created when the model is chosen.

CREATE EXTENSION IF NOT EXISTS vector;
CREATE SCHEMA IF NOT EXISTS metaontoos_knowledge;

CREATE TABLE IF NOT EXISTS metaontoos_knowledge.documents (
  workspace_id text NOT NULL REFERENCES metaontoos_shared.workspaces(id) ON DELETE RESTRICT,
  id uuid NOT NULL,
  source_kind text NOT NULL CHECK(source_kind IN ('file','http','manual')),
  source_ref text NOT NULL CHECK(length(source_ref) BETWEEN 1 AND 500),
  title text NOT NULL CHECK(length(title) BETWEEN 1 AND 300),
  content_hash text CHECK(content_hash ~ '^[a-f0-9]{64}$'),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(workspace_id,id)
);

CREATE TABLE IF NOT EXISTS metaontoos_knowledge.chunks (
  workspace_id text NOT NULL,
  id uuid NOT NULL,
  document_id uuid NOT NULL,
  ordinal integer NOT NULL CHECK(ordinal>=0),
  text text NOT NULL CHECK(length(text)>0),
  chunking_version text NOT NULL CHECK(length(chunking_version) BETWEEN 1 AND 64),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(workspace_id,id),
  UNIQUE(workspace_id,document_id,ordinal),
  FOREIGN KEY(workspace_id,document_id) REFERENCES metaontoos_knowledge.documents(workspace_id,id) ON DELETE RESTRICT
);

CREATE TABLE IF NOT EXISTS metaontoos_knowledge.embeddings (
  workspace_id text NOT NULL,
  id uuid NOT NULL,
  chunk_id uuid NOT NULL,
  model text NOT NULL CHECK(length(model) BETWEEN 1 AND 120),
  dimension integer NOT NULL CHECK(dimension BETWEEN 1 AND 8192),
  metric text NOT NULL CHECK(metric IN ('cosine','l2','inner_product')),
  chunking_version text NOT NULL,
  index_version text NOT NULL,
  embedding vector NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(workspace_id,id),
  UNIQUE(workspace_id,chunk_id,model,chunking_version,index_version),
  FOREIGN KEY(workspace_id,chunk_id) REFERENCES metaontoos_knowledge.chunks(workspace_id,id) ON DELETE RESTRICT,
  CONSTRAINT embeddings_dimension_matches CHECK(vector_dims(embedding)=dimension)
);

CREATE TABLE IF NOT EXISTS metaontoos_knowledge.citations (
  workspace_id text NOT NULL,
  id uuid NOT NULL,
  chunk_id uuid NOT NULL,
  document_id uuid NOT NULL,
  quote text NOT NULL CHECK(length(quote)>0),
  start_offset integer NOT NULL CHECK(start_offset>=0),
  end_offset integer NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(workspace_id,id),
  FOREIGN KEY(workspace_id,chunk_id) REFERENCES metaontoos_knowledge.chunks(workspace_id,id) ON DELETE RESTRICT,
  CONSTRAINT citations_offsets_ordered CHECK(end_offset>start_offset)
);

CREATE TABLE IF NOT EXISTS metaontoos_knowledge.extraction_runs (
  workspace_id text NOT NULL,
  id uuid NOT NULL,
  status text NOT NULL CHECK(status IN ('running','succeeded','failed')),
  model text NOT NULL,
  prompt_version text NOT NULL,
  error text,
  created_at timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz,
  PRIMARY KEY(workspace_id,id)
);

CREATE TABLE IF NOT EXISTS metaontoos_knowledge.candidates (
  workspace_id text NOT NULL,
  id uuid NOT NULL,
  run_id uuid NOT NULL,
  kind text NOT NULL CHECK(kind IN ('entity','relation','attribute')),
  payload jsonb NOT NULL CHECK(jsonb_typeof(payload)='object'),
  status text NOT NULL CHECK(status IN ('pending','accepted','rejected')),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(workspace_id,id),
  FOREIGN KEY(workspace_id,run_id) REFERENCES metaontoos_knowledge.extraction_runs(workspace_id,id) ON DELETE RESTRICT
);

CREATE TABLE IF NOT EXISTS metaontoos_knowledge.promotions (
  workspace_id text NOT NULL,
  id uuid NOT NULL,
  candidate_id uuid NOT NULL,
  receipt jsonb NOT NULL CHECK(jsonb_typeof(receipt)='object'),
  promoted_kind text NOT NULL,
  promoted_id text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(workspace_id,id),
  UNIQUE(workspace_id,candidate_id),
  FOREIGN KEY(workspace_id,candidate_id) REFERENCES metaontoos_knowledge.candidates(workspace_id,id) ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS chunks_document ON metaontoos_knowledge.chunks(workspace_id,document_id,ordinal);
CREATE INDEX IF NOT EXISTS embeddings_chunk ON metaontoos_knowledge.embeddings(workspace_id,chunk_id);
CREATE INDEX IF NOT EXISTS candidates_run ON metaontoos_knowledge.candidates(workspace_id,run_id,created_at);

DO $$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['documents','chunks','embeddings','citations','extraction_runs','candidates','promotions'] LOOP
    EXECUTE format('ALTER TABLE metaontoos_knowledge.%I ENABLE ROW LEVEL SECURITY',t);
    EXECUTE format('ALTER TABLE metaontoos_knowledge.%I FORCE ROW LEVEL SECURITY',t);
    IF NOT EXISTS(SELECT FROM pg_policies WHERE schemaname='metaontoos_knowledge' AND tablename=t AND policyname='workspace_scope') THEN
      EXECUTE format('CREATE POLICY workspace_scope ON metaontoos_knowledge.%I TO metaontoos_ontology_app USING (workspace_id=current_setting(''metaontoos.workspace_id'',true) AND EXISTS(SELECT FROM metaontoos_shared.workspaces w WHERE w.id=workspace_id)) WITH CHECK (workspace_id=current_setting(''metaontoos.workspace_id'',true) AND EXISTS(SELECT FROM metaontoos_shared.workspaces w WHERE w.id=workspace_id))',t);
    END IF;
  END LOOP;
END $$;

REVOKE ALL ON SCHEMA metaontoos_knowledge FROM PUBLIC;
GRANT USAGE ON SCHEMA metaontoos_knowledge TO metaontoos_ontology_app;
REVOKE ALL ON ALL TABLES IN SCHEMA metaontoos_knowledge FROM PUBLIC,metaontoos_ontology_app;
-- Evidence and derived vectors are append-only; only extraction workflow state may move.
GRANT SELECT,INSERT ON
  metaontoos_knowledge.documents,
  metaontoos_knowledge.chunks,
  metaontoos_knowledge.embeddings,
  metaontoos_knowledge.citations,
  metaontoos_knowledge.promotions
TO metaontoos_ontology_app;
GRANT SELECT,INSERT,UPDATE ON
  metaontoos_knowledge.extraction_runs,
  metaontoos_knowledge.candidates
TO metaontoos_ontology_app;
