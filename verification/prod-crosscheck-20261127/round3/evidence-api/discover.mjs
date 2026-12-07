// Round3 API discovery: read-only probes that print compact summaries.
// Usage: node discover.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const cfg = JSON.parse(fs.readFileSync('D:/Hermes/Runtime/MetaOntoOS/development/backend-config.json', 'utf8'));
const SESSION = fs.readFileSync(path.join(here, 'raw', 'session.txt'), 'utf8').trim();
const API = 'http://127.0.0.1:3104';
const UI = 'http://127.0.0.1:3103';
fs.mkdirSync(path.join(here, 'raw'), { recursive: true });

const out = [];
async function probe(name, method, url, { body, headers = {}, token = true, cookie = true } = {}) {
  const h = { accept: 'application/json', ...headers };
  if (token) h.authorization = `Bearer ${cfg.apiToken}`;
  if (cookie) h.cookie = `metaontoos_session=${SESSION}`;
  if (body !== undefined) h['content-type'] = 'application/json';
  const t0 = performance.now();
  try {
    const res = await fetch(url, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body), redirect: 'manual', signal: AbortSignal.timeout(30000) });
    const text = await res.text();
    const ms = Math.round(performance.now() - t0);
    fs.writeFileSync(path.join(here, 'raw', `discover-${name}.json`), text);
    out.push({ name, method, url, status: res.status, bytes: Buffer.byteLength(text), ms, text });
    return { status: res.status, text };
  } catch (e) {
    out.push({ name, method, url, status: 0, bytes: 0, ms: 0, text: `ERR ${e.name}: ${e.message}` });
    return { status: 0, text: '' };
  }
}
const short = (t, n = 160) => String(t ?? '').replace(/\s+/g, ' ').slice(0, n);

const model = await probe('ontology-model', 'GET', `${API}/api/ontology/model`);
await probe('ontology-archive-model', 'GET', `${API}/api/ontology/archive/model`);
await probe('registration-context', 'GET', `${API}/api/ontology/modeling/registration-context`);
const drafts = await probe('drafts', 'GET', `${API}/api/ontology/drafts`);
await probe('kernel-models', 'GET', `${API}/api/ontology/kernel/models`);
const active = await probe('kernel-active', 'GET', `${API}/api/ontology/kernel/models/active`);
await probe('data-assets', 'GET', `${API}/api/data/assets`);
await probe('data-services', 'GET', `${API}/api/data/services`);
await probe('data-governance', 'GET', `${API}/api/data/governance`);
await probe('data-integration-datasets', 'GET', `${API}/api/data/integration/datasets`);
await probe('data-integration-schedules', 'GET', `${API}/api/data/integration/schedules`);
await probe('data-integration-runs', 'GET', `${API}/api/data/integration/runs`);
await probe('data-integration-connectors', 'GET', `${API}/api/data/integration/connectors`);
await probe('data-columnar', 'GET', `${API}/api/data/columnar`);
await probe('ai-resources', 'GET', `${API}/api/ai/resources`);
await probe('ai-employees', 'GET', `${API}/api/ai/employees`);
await probe('shared-state', 'GET', `${API}/api/shared/state`);
await probe('knowledge-documents', 'GET', `${API}/api/knowledge/documents`);
await probe('app-list', 'POST', `${API}/api/application/apps/list`, { body: {} });
await probe('app-proposals', 'POST', `${API}/api/application/proposals/list`, { body: {} });
await probe('auth-session', 'GET', `${API}/api/auth/session`);
await probe('ui-session', 'GET', `${UI}/metaontoos-platform/auth/session`);
await probe('ui-auth-config', 'GET', `${UI}/metaontoos-platform/auth/config`);
await probe('data-mapping-context', 'GET', `${API}/api/data/semantic/mapping/context`);
await probe('data-compute-defs', 'GET', `${API}/api/data/compute/definitions`);
await probe('data-metrics', 'GET', `${API}/api/data/metrics`);

for (const r of out) console.log(`${r.name.padEnd(28)} ${String(r.status).padStart(4)} ${String(r.bytes).padStart(7)}B ${String(r.ms).padStart(5)}ms  ${short(r.text)}`);

function summarise(label, text) {
  let v; try { v = JSON.parse(text); } catch { console.log(`\n## ${label}: non-JSON`); return; }
  console.log(`\n## ${label} keys=${Array.isArray(v) ? `[array ${v.length}]` : Object.keys(v).join(',')}`);
  return v;
}
const m = summarise('ontology-model', model.text);
if (m && typeof m === 'object') {
  const types = m.objectTypes ?? m.types ?? m.model?.objectTypes ?? [];
  console.log(`objectTypes=${Array.isArray(types) ? types.length : 'n/a'} revision=${m.revision} version=${m.version}`);
  for (const t of (Array.isArray(types) ? types : [])) {
    const props = (t.properties ?? []).map(p => `${p.id}:${p.type}`);
    console.log(`  type ${t.id} name=${t.name ?? ''} props=[${props.join(' ')}]`);
  }
  const rels = m.relations ?? [];
  if (Array.isArray(rels) && rels.length) console.log(`relations=${rels.length} ids=[${rels.slice(0, 12).map(r => r.id).join(' ')}]`);
}
const d = summarise('drafts', drafts.text);
if (d && typeof d === 'object' && Array.isArray(d.items)) console.log(`draft items=${d.items.length}`);
const a = summarise('kernel-active', active.text);
if (a && typeof a === 'object') console.log(`active keys=${Object.keys(a).join(',')} revision=${a.revision ?? a.model?.revision}`);
for (const name of ['data-assets', 'data-services', 'data-governance', 'data-integration-datasets', 'data-integration-schedules', 'data-integration-runs', 'data-integration-connectors', 'ai-resources', 'ai-employees', 'knowledge-documents', 'data-columnar', 'data-metrics', 'data-compute-defs']) {
  const r = out.find(x => x.name === name); if (!r) continue;
  const v = summarise(name, r.text);
  if (v && typeof v === 'object') {
    const items = v.items ?? v.assets ?? v.services ?? v.datasets ?? v.schedules ?? v.runs ?? v.connectors ?? v.resources ?? v.employees ?? v.documents ?? v.metrics ?? v.definitions;
    if (Array.isArray(items)) {
      console.log(`  items=${items.length} ids=[${items.slice(0, 10).map(i => i.id ?? i.datasetId ?? i.name).join(' ')}]`);
    }
  }
}
