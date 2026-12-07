/**
 * Read-only: dump the head model's workbench sections and compare the intermediate
 * projections used by `publishObjectRelease`.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { api, devSession } from './lib/local-api.mjs';

const OUT = join(dirname(fileURLToPath(import.meta.url)), 'evidence');
mkdirSync(OUT, { recursive: true });

const session = await devSession();
const headers = { cookie: session.cookie, origin: 'http://127.0.0.1:3103' };

const head = (await api('/api/ontology/kernel/models/local-ontology/versions/auto-23', { headers })).body;
const active = (await api('/api/ontology/kernel/models/active', { headers })).body;

const headDef = head.definition ?? head;
const activeDef = active.definition ?? active;
const source = headDef.sections?.source ?? {};
const working = source.working ?? {};

const summary = {
  headVersion: headDef.version,
  headRevision: head.revision,
  headStatus: head.status,
  sectionsKeys: Object.keys(headDef.sections ?? {}),
  sourceKeys: Object.keys(source),
  workingCounts: Object.fromEntries(Object.entries(working).map(([key, value]) => [key, Array.isArray(value) ? value.length : typeof value])),
  releasesInSection: Array.isArray(headDef.sections?.releases) ? headDef.sections.releases.length : null,
  releasesInSource: Array.isArray(source.releases) ? source.releases.length : null,
  activeVersion: activeDef.version,
  activeStatus: active.status,
  activeRevision: active.revision,
  activeObjectTypes: (activeDef.objectTypes ?? []).length,
  headObjectTypes: (headDef.objectTypes ?? []).length,
  activeSectionsKeys: Object.keys(activeDef.sections ?? {}),
  activeSourceReleases: Array.isArray(activeDef.sections?.source?.releases) ? activeDef.sections.source.releases.length : null,
  activeReleaseSection: Array.isArray(activeDef.sections?.releases) ? activeDef.sections.releases.length : null,
  bindingsForPartner: (working.bindings ?? []).filter(b => b.objectId === 'partner').map(b => ({ id: b.id, sourceId: b.sourceId, sourceEntity: b.sourceEntity, sourceKey: b.sourceKey, mappings: b.mappings?.length })),
  sources: (source.sources ?? []).map(s => ({ id: s.id, name: s.name, mode: s.mode, status: s.status, entityCount: Array.isArray(s.entities) ? s.entities.length : null, entities: (s.entities ?? []).map(e => ({ id: e.id, fields: e.fields ?? null, records: Array.isArray(e.records) ? e.records.length : null, hasAssetRef: Boolean(e.assetRef) })) })),
  objectPocMaterialBindings: (working.bindings ?? []).filter(b => b.objectId === 'object-poc-material').length,
  partnerObject: (working.objects ?? []).find(o => o.id === 'partner') ?? null,
};

writeFileSync(join(OUT, 'head-sections.json'), JSON.stringify({ summary, headDefinition: headDef, activeDefinition: activeDef }, null, 2));
console.log(JSON.stringify(summary, null, 2).slice(0, 6000));
