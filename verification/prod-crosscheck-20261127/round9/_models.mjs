// One-off: full kernel model list + active definition section shape.
import fs from 'node:fs';
import path from 'node:path';
const H = 'http://127.0.0.1:3103/metaontoos-platform';
const ACCOUNT = '0c70afbb-ec57-4b6e-ae1a-ad77a12aec4e';
const OUT = path.join(import.meta.dirname, 'evidence-core9');
const login = await fetch(`${H}/auth/login`, {
  method: 'POST',
  headers: { 'content-type': 'application/json', accept: 'application/json', 'x-metaontoos-account-match': ACCOUNT, origin: 'http://127.0.0.1:3103' },
  body: JSON.stringify({ email: process.env.METAONTOOS_EMAIL || 'admin@metaontoos.com', password: process.env.METAONTOOS_PASSWORD }),
});
const cookie = (login.headers.getSetCookie?.() || []).map((c) => c.split(';')[0]).join('; ');
const get = async (p) => {
  const r = await fetch(H + p, { headers: { accept: 'application/json', cookie, 'x-metaontoos-account-match': ACCOUNT } });
  return { status: r.status, body: await r.json().catch(() => null) };
};
const models = await get('/ontology-kernel-api/models?page=1&pageSize=50');
const active = await get('/ontology-kernel-api/models/active');
const snapshotKeys = active.body?.definition?.sections?.snapshot ? Object.keys(active.body.definition.sections.snapshot) : [];
const snapshotCounts = {};
for (const k of snapshotKeys) {
  const v = active.body.definition.sections.snapshot[k];
  snapshotCounts[k] = Array.isArray(v) ? v.length : typeof v === 'object' ? Object.keys(v).length : v;
}
const out = {
  at: new Date().toISOString(),
  models: models.body?.items?.map((it) => ({ modelId: it.modelId, version: it.version, status: it.status, active: it.active, activeInModel: it.activeInModel, workspaceActive: it.workspaceActive, revision: it.revision, digest: it.digest?.slice(0, 16) })),
  pagination: models.body?.pagination,
  active: {
    revision: active.body?.revision,
    status: active.body?.status,
    modelId: active.body?.definition?.modelId,
    version: active.body?.definition?.version,
    objectTypes: active.body?.definition?.objectTypes?.length,
    relationTypes: active.body?.definition?.relationTypes?.length,
    sections: Object.fromEntries(Object.entries(active.body?.definition?.sections || {}).map(([k, v]) => [k, Array.isArray(v) ? v.length : typeof v])),
    snapshotKeys,
    snapshotCounts,
  },
};
fs.writeFileSync(path.join(OUT, 'models-full.json'), JSON.stringify(out, null, 2));
console.log(JSON.stringify(out, null, 1).slice(0, 6000));
