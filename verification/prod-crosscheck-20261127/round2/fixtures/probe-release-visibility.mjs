/**
 * Read-only: does a formal object release that already exists in the *active* published
 * snapshot become visible to `mode=published` object reads?
 *
 * If active carries a valid release (bindings + sources) and the published query still
 * fails, the read path is not resolving releases from the snapshot that published the
 * release — that is the defect, independent of any fixture we could create.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { api, devSession } from './lib/local-api.mjs';

const OUT = join(dirname(fileURLToPath(import.meta.url)), 'evidence');
mkdirSync(OUT, { recursive: true });

const session = await devSession();
const headers = { cookie: session.cookie, origin: 'http://127.0.0.1:3103' };

const query = (objectId, mode, version) => api('/api/ontology/objects/query', {
  method: 'POST',
  headers,
  body: { request: { objectId, mode, ...(version ? { version } : {}), page: 1, pageSize: 10 } },
});

const active = (await api('/api/ontology/kernel/models/active', { headers })).body;
const activeDefinition = active.definition ?? active;
const activeReleases = (activeDefinition.sections?.releases ?? activeDefinition.sections?.source?.releases ?? [])
  .map(release => ({
    objectId: release.objectId ?? null,
    version: release.version,
    publication: release.publication ?? null,
    deleted: release.deleted ?? false,
    bindings: (release.snapshot?.bindings ?? []).length,
    sources: (release.snapshot?.sources ?? []).length,
    mappedObjectPresent: (release.snapshot?.objects ?? []).some(object => object.id === release.objectId),
  }));

const results = {};
for (const target of ['partner', 'object-poc-material', 'object-create-ab7ec79e-7617-49c6-ae2e-b692230399d0']) {
  const releases = activeReleases.filter(release => release.objectId === target);
  results[target] = {
    activeReleases: releases,
    draft: await query(target, 'draft'),
    published: await query(target, 'published'),
    ...(releases.length ? { publishedPinned: await query(target, 'published', releases.at(-1).version) } : {}),
  };
  for (const [name, result] of Object.entries(results[target])) {
    if (!result || typeof result !== 'object' || !('status' in result)) continue;
    console.log(target, name, result.status, JSON.stringify(result.body).slice(0, 220));
  }
}

// Draft row counts prove the binding/source/row path itself works for the same objects.
const summary = {
  generatedAt: new Date().toISOString(),
  activeVersion: activeDefinition.version,
  activeRevision: active.revision,
  activeReleases,
  observed: Object.fromEntries(Object.entries(results).map(([objectId, entry]) => [objectId, {
    activeReleases: entry.activeReleases,
    draft: { status: entry.draft.status, rows: entry.draft.body?.rows?.length ?? entry.draft.body?.items?.length ?? null, code: entry.draft.body?.code ?? null, keys: entry.draft.body && typeof entry.draft.body === 'object' ? Object.keys(entry.draft.body) : null },
    published: { status: entry.published.status, code: entry.published.body?.code ?? null, message: entry.published.body?.message ?? null },
    publishedPinned: entry.publishedPinned ? { status: entry.publishedPinned.status, code: entry.publishedPinned.body?.code ?? null } : null,
  }])),
};
writeFileSync(join(OUT, 'release-visibility.json'), JSON.stringify({ summary, results }, null, 2));
console.log(JSON.stringify(summary.observed, null, 2));
