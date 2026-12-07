/**
 * Read-only inspection of the local published-object path.
 *
 * Answers: where does `mode=published` lose the release / source binding?
 * Writes nothing except the JSON evidence file under ./evidence/.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { api, devSession, listAccounts, objectsOf, redact, host } from './lib/local-api.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const OUT = join(HERE, 'evidence');
mkdirSync(OUT, { recursive: true });

const report = { generatedAt: new Date().toISOString(), steps: {} };

function pickSnapshot(snapshot) {
  const model = snapshot?.model ?? {};
  const working = model.working ?? {};
  const releases = Array.isArray(model.releases) ? model.releases : [];
  return {
    revision: snapshot?.revision,
    updatedAt: snapshot?.updatedAt,
    modelKeys: Object.keys(model),
    workingCounts: Object.fromEntries(Object.entries(working).map(([key, value]) => [key, Array.isArray(value) ? value.length : typeof value])),
    releaseCount: releases.length,
    releases: releases.map(release => ({
      objectId: release.objectId,
      version: release.version,
      publication: release.publication,
      deleted: release.deleted === true,
      publishedAt: release.publishedAt,
      hasSnapshot: Boolean(release.snapshot),
      snapshotKeys: release.snapshot ? Object.keys(release.snapshot) : null,
      snapshotObjectCount: Array.isArray(release.snapshot?.objects) ? release.snapshot.objects.length : null,
      snapshotBindingCount: Array.isArray(release.snapshot?.bindings) ? release.snapshot.bindings.length : null,
      snapshotSourceCount: Array.isArray(release.snapshot?.sources) ? release.snapshot.sources.length : null,
      boundFilePinCount: Array.isArray(release.boundFilePins) ? release.boundFilePins.length : 0,
      hasLocalSource: Boolean(release.localSource),
      localSourceFileCount: Array.isArray(release.localSource?.files) ? release.localSource.files.length : null,
    })),
    objectIds: objectsOf(model).map(object => object.id),
    bindings: (working.bindings ?? []).map(binding => ({
      id: binding.id, objectId: binding.objectId, sourceId: binding.sourceId, sourceEntity: binding.sourceEntity,
      mappingCount: Array.isArray(binding.mappings) ? binding.mappings.length : 0,
      hasAssetRef: Boolean(binding.assetRef),
    })),
    sources: (model.sources ?? []).map(source => ({
      id: source.id, name: source.name, mode: source.mode, status: source.status,
      hasAssetRef: Boolean(source.assetRef), assetRefDataSetId: source.assetRef?.dataSetId ?? null,
      entityCount: Array.isArray(source.entities) ? source.entities.length : null,
      entityRefs: (source.entities ?? []).map(entity => ({ id: entity.id, hasAssetRef: Boolean(entity.assetRef), assetRefDataSetId: entity.assetRef?.dataSetId ?? null, recordCount: Array.isArray(entity.records) ? entity.records.length : null })),
    })),
  };
}

async function main() {
  const session = await devSession();
  report.steps.session = { user: session.user, expiresAt: session.expiresAt };
  const accounts = await listAccounts(session.cookie);
  // The dev-session user is itself a workspace account; prefer an exact id match, else its own id.
  const accountId = session.user?.id
    ?? accounts.find(item => item?.email === session.user?.email)?.id;
  report.steps.accountsCount = accounts.length;
  report.steps.accountId = accountId;

  const archive = await api('/api/ontology/archive/model', { headers: { cookie: session.cookie, origin: 'http://127.0.0.1:3103' } });
  report.steps.archive = { status: archive.status, ms: archive.ms, ...(archive.status === 200 ? pickSnapshot(archive.body) : { error: archive.body }) };
  if (archive.status === 200) writeFileSync(join(OUT, 'archive-model.json'), JSON.stringify(archive.body, null, 2));

  const authed = { cookie: session.cookie, origin: 'http://127.0.0.1:3103' };
  const models = await api('/api/ontology/kernel/models?page=1&pageSize=50', { headers: authed });
  report.steps.kernelModels = { status: models.status, body: redact(models.body) };

  const active = await api('/api/ontology/kernel/models/active', { headers: authed });
  report.steps.kernelActive = { status: active.status, body: redact(active.body) };

  const registration = await api('/api/ontology/modeling/registration-context', { headers: authed });
  report.steps.registrationContext = {
    status: registration.status,
    body: registration.status === 200 ? {
      workspaceRevision: registration.body.workspaceRevision, modelRevision: registration.body.modelRevision,
      modelVersion: registration.body.modelVersion, source: registration.body.source, digest: registration.body.digest,
    } : redact(registration.body),
  };

  // Per-object published sweep through the host proxy (what the app centre actually does).
  const objectIds = report.steps.archive.objectIds ?? [];
  const sweep = [];
  for (const objectId of objectIds) {
    const body = { request: { objectId, mode: 'published', page: 1, pageSize: 1 } };
    const query = await host('/metaontoos-platform/ontology-api/objects/query', { cookie: session.cookie, account: accountId, method: 'POST', body });
    sweep.push({ objectId, status: query.status, code: query.body?.code ?? null, message: query.body?.message ?? null, totalRows: query.body?.totalRows ?? null });
  }
  report.steps.publishedSweep = sweep;
  report.steps.publishedSweepSummary = {
    total: sweep.length,
    ok: sweep.filter(item => item.status === 200).length,
    byCode: sweep.reduce((acc, item) => { const key = String(item.code ?? item.status); acc[key] = (acc[key] ?? 0) + 1; return acc; }, {}),
  };

  writeFileSync(join(OUT, 'inspect-state.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify({
    archive: report.steps.archive.status,
    releases: report.steps.archive.releases ?? null,
    kernelModels: report.steps.kernelModels.status,
    kernelActive: report.steps.kernelActive.status,
    registration: report.steps.registrationContext,
    publishedSweepSummary: report.steps.publishedSweepSummary,
  }, null, 2));
}

main().catch(error => { console.error(error); process.exitCode = 1; });
