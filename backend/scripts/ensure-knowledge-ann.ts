/**
 * Build the HNSW index for the configured embedding model. Runs as a release/ops step, not in the
 * request path: the index expression fixes the dimension, so it must be created after the model is
 * chosen and can stay absent while embeddings are unconfigured.
 *
 * Idempotent: the index name includes dimension and metric; an existing index is reported, not rebuilt.
 */
import {readFile} from 'node:fs/promises';
import postgres from 'postgres';
import {readConfig} from '../src/config.ts';

const config = await readConfig();
const embedding = config.embedding;
if (!embedding) {
  console.log(JSON.stringify({indexed: false, reason: 'EMBEDDING_NOT_CONFIGURED'}));
  process.exit(0);
}
if (!Number.isSafeInteger(embedding.dimension) || embedding.dimension < 1 || embedding.dimension > 8192) throw new Error('Invalid embedding dimension');
if (!/^[A-Za-z0-9._/-]{1,200}$/.test(embedding.model)) throw new Error('Invalid embedding model name');
const ops = embedding.metric === 'cosine' ? 'vector_cosine_ops' : embedding.metric === 'l2' ? 'vector_l2_ops' : 'vector_ip_ops';
const name = `knowledge_embeddings_ann_${embedding.dimension}_${embedding.metric}`;
const admin = JSON.parse(await readFile(process.env.METAONTOOS_ADMIN_CONFIG ?? new URL('../.local/migration-admin.json', import.meta.url), 'utf8'));
const sql = postgres(admin.databaseUrl, {max: 1, onnotice: () => {}});
try {
  const existing = await sql`select 1 from pg_indexes where schemaname='metaontoos_knowledge' and tablename='embeddings' and indexname=${name}`;
  if (!existing.length) {
    await sql.unsafe(`create index ${name} on metaontoos_knowledge.embeddings using hnsw ((embedding::vector(${embedding.dimension})) ${ops}) where model = '${embedding.model}' and dimension = ${embedding.dimension} and metric = '${embedding.metric}'`);
  }
  const [row] = await sql`select indexdef from pg_indexes where schemaname='metaontoos_knowledge' and indexname=${name}`;
  const [count] = await sql`select count(*)::int as n from metaontoos_knowledge.embeddings where model=${embedding.model} and dimension=${embedding.dimension} and metric=${embedding.metric}`;
  console.log(JSON.stringify({indexed: true, index: name, rows: count?.n ?? 0, created: !existing.length, definition: row?.indexdef ?? null}));
} finally {
  await sql.end();
}
