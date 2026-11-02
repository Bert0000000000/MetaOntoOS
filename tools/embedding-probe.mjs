/**
 * Discover and verify an OpenAI-compatible embedding endpoint without storing the key.
 *
 * Usage:
 *   EMBEDDING_BASE_URL=https://cn-beijing.maas.qianwenaiapi.com/api/v1 \
 *   EMBEDDING_API_KEY=... [EMBEDDING_MODEL=...] node tools/embedding-probe.mjs
 *
 * Prints the models that look like embeddings, then requests one vector and reports its dimension,
 * norm and latency. The key is never printed. The response shape is checked against the client the
 * API uses (`data[].embedding`), so a non-compatible gateway is detected before configuration.
 */
const base = (process.env.EMBEDDING_BASE_URL ?? 'https://cn-beijing.maas.qianwenaiapi.com/api/v1').replace(/\/$/, '');
const key = process.env.EMBEDDING_API_KEY;
const preferred = process.env.EMBEDDING_MODEL;
if (!key) {
  console.error('EMBEDDING_API_KEY is required.');
  process.exit(2);
}
const headers = {Authorization: `Bearer ${key}`, Accept: 'application/json', 'Content-Type': 'application/json'};

async function json(path, init) {
  const started = Date.now();
  const response = await fetch(base + path, {...init, signal: AbortSignal.timeout(20_000)});
  const text = await response.text();
  let body;
  try { body = JSON.parse(text); } catch { body = text.slice(0, 300); }
  return {status: response.status, body, elapsedMs: Date.now() - started};
}

const models = await json('/models', {headers});
const ids = Array.isArray(models.body?.data) ? models.body.data.map(item => item?.id).filter(id => typeof id === 'string') : [];
const embeddingModels = ids.filter(id => /embed/i.test(id));
console.log(JSON.stringify({step: 'models', status: models.status, total: ids.length, embeddingModels}, null, 2));
if (models.status !== 200) {
  console.error('Model listing failed; the key or endpoint may not allow it. Supply EMBEDDING_MODEL to skip listing.');
  process.exit(1);
}

const model = preferred ?? embeddingModels[0] ?? ids[0];
if (!model) {
  console.error('No model id available; supply EMBEDDING_MODEL.');
  process.exit(1);
}
const probe = await json('/embeddings', {method: 'POST', headers, body: JSON.stringify({model, input: ['采购审批流程与金额阈值']})});
const vector = probe.body?.data?.[0]?.embedding;
if (probe.status !== 200 || !Array.isArray(vector) || !vector.length || !vector.every(value => typeof value === 'number' && Number.isFinite(value))) {
  console.error(JSON.stringify({step: 'embedding', status: probe.status, body: probe.body}, null, 2));
  process.exit(1);
}
const norm = Math.sqrt(vector.reduce((sum, value) => sum + value * value, 0));
console.log(JSON.stringify({step: 'embedding', status: probe.status, model, dimension: vector.length, norm: Number(norm.toFixed(6)), latencyMs: probe.elapsedMs, compatible: true}, null, 2));
