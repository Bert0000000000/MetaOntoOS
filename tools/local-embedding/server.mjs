/**
 * Local, OpenAI-compatible embeddings for acceptance runs.
 *
 * This is a real sentence-transformer model (all-MiniLM-L6-v2, 384 dimensions, cosine) served from
 * the local machine. The model is downloaded from hf-mirror.com on first start and cached outside
 * this repository. It exists so retrieval can be verified without a vendor endpoint; it is not a
 * production embedding choice and must not be referenced by deployment configuration.
 */
import {createServer} from 'node:http';
import {env,pipeline} from '@xenova/transformers';

const MODEL = process.env.EMBEDDING_MODEL ?? 'Xenova/all-MiniLM-L6-v2';
const PORT = Number(process.env.EMBEDDING_PORT ?? 5901);
const MAX_BATCH = 64;
env.remoteHost = process.env.EMBEDDING_REMOTE_HOST ?? 'https://hf-mirror.com';
env.remotePathTemplate = '{model}/resolve/{revision}/';
env.allowLocalModels = false;
env.useBrowserCache = false;

const extractor = await pipeline('feature-extraction', MODEL, {quantized: true});
const dimension = 384;

function fail(res, status, message) {
  res.writeHead(status, {'Content-Type': 'application/json; charset=utf-8'});
  res.end(JSON.stringify({error: {message}}));
}

const server = createServer(async (req, res) => {
  if (req.method === 'GET' && req.url === '/health') {
    res.writeHead(200, {'Content-Type': 'application/json; charset=utf-8'});
    res.end(JSON.stringify({ready: true, model: MODEL, dimension}));
    return;
  }
  if (req.method !== 'POST' || req.url !== '/v1/embeddings') return fail(res, 404, 'not found');
  let body = '';
  for await (const part of req) {
    body += part;
    if (body.length > 1024 * 1024) return fail(res, 413, 'payload too large');
  }
  let value;
  try { value = JSON.parse(body); } catch { return fail(res, 400, 'invalid json'); }
  const inputs = Array.isArray(value?.input) ? value.input : typeof value?.input === 'string' ? [value.input] : undefined;
  if (!inputs || !inputs.length || inputs.length > MAX_BATCH || !inputs.every(text => typeof text === 'string' && text.length > 0 && text.length <= 8000)) {
    return fail(res, 422, 'input must be 1-64 non-empty strings of at most 8000 characters');
  }
  if (value?.model && value.model !== MODEL) return fail(res, 422, 'model mismatch: ' + MODEL);
  try {
    const output = await extractor(inputs, {pooling: 'mean', normalize: true});
    const vectors = output.tolist();
    res.writeHead(200, {'Content-Type': 'application/json; charset=utf-8'});
    res.end(JSON.stringify({object: 'list', model: MODEL, data: vectors.map((embedding, index) => ({object: 'embedding', index, embedding}))}));
  } catch (error) {
    fail(res, 500, 'embedding failed: ' + (error instanceof Error ? error.message : 'unknown'));
  }
});
server.listen(PORT, '127.0.0.1', () => console.log(JSON.stringify({ready: true, model: MODEL, dimension, port: PORT})));
