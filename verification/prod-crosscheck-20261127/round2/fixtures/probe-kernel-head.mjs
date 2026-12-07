/**
 * Read-only probe of the kernel head model: does the model that serves reads
 * carry a formal release log / bindings at all?
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { api, devSession, redact } from './lib/local-api.mjs';

const OUT = join(dirname(fileURLToPath(import.meta.url)), 'evidence');
mkdirSync(OUT, { recursive: true });
const authed = cookie => ({ cookie, origin: 'http://127.0.0.1:3103' });

function shape(definition) {
  const d = definition ?? {};
  const releases = Array.isArray(d.releases) ? d.releases : Array.isArray(d.sections?.releases) ? d.sections.releases : null;
  const objectTypes = d.objectTypes ?? d.sections?.objectTypes ?? [];
  return {
    keys: Object.keys(d),
    sectionKeys: d.sections ? Object.keys(d.sections) : null,
    modelId: d.modelId, version: d.version, revision: d.revision,
    objectTypeIds: objectTypes.map(o => o.id),
    releaseCount: releases ? releases.length : null,
    releases: (releases ?? []).map(r => ({ objectId: r.objectId, version: r.version, deleted: r.deleted, snapshotObjectCount: r.snapshot?.objects?.length, snapshotBindingCount: r.snapshot?.bindings?.length })),
    bindingCount: Array.isArray(d.sections?.bindings) ? d.sections.bindings.length : null,
    sourceCount: Array.isArray(d.sections?.sources) ? d.sections.sources.length : null,
    workingKey: d.working ? Object.keys(d.working) : null,
  };
}

const session = await devSession();
const headers = authed(session.cookie);

const active = await api('/api/ontology/kernel/models/active', { headers });
const model = await api(`/api/ontology/kernel/models/${encodeURIComponent('local-ontology')}/versions/auto-23`, { headers });
const directory = await api('/api/ontology/kernel/models?page=1&pageSize=100', { headers });

const report = {
  generatedAt: new Date().toISOString(),
  active: { status: active.status, body: redact(active.body) },
  auto23: { status: model.status, shape: model.status === 200 ? shape(model.body?.definition ?? model.body) : redact(model.body) },
  directory: {
    status: directory.status,
    total: directory.body?.totalRows ?? directory.body?.total ?? null,
    dataRevision: directory.body?.dataRevision,
    head: directory.body?.head ?? null,
    items: (directory.body?.items ?? []).slice(0, 6),
  },
};
writeFileSync(join(OUT, 'kernel-head.json'), JSON.stringify(report, null, 2));
console.log(JSON.stringify(report, null, 2).slice(0, 4000));
