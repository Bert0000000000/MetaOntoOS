/**
 * Published-mode acceptance fixture for the local fixed instance (new report #94 / A-B-01).
 *
 * WHY: the workbench application surface always reads `mode=published`, and round2 measured
 * 0/28 object types answering 200. This script answers one question with evidence:
 * is that a missing fixture, or a defect in how `mode=published` resolves its release?
 *
 * WHAT IT DOES (in order):
 *   plan   read-only. Reproduces the live failure offline and then proves that the SAME product
 *          read path (`openBoundObjectReader` + `queryBoundObject`) returns rows as soon as the
 *          formal release is present in the model the reader actually resolves. No writes.
 *   apply  asks the only official write channel (`POST /api/ontology/kernel/commands`
 *          kind=saveModel) to store the fixture release. Everything is recorded, including the
 *          rejection. If it ever succeeds it verifies the live endpoint and rolls back by default.
 *   status read-only summary of the current head/active releases for the target object.
 *   rollback restore the head definition captured by a successful `apply` (CAS on revision).
 *
 * SAFETY: no backend/frontend source writes, no restart, no production, no data deletion,
 * no direct Neo4j mutation. Every mutating step is guarded and reversible, and `rollback`
 * is a no-op when `apply` never committed.
 *
 * Run with the repo's tsx (backend pins it):
 *   backend/node_modules/.bin/tsx.cmd verification/prod-crosscheck-20261127/round2/fixtures/fixture-published.ts plan
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { api, devSession, host, loadConfig, WORKSPACE_ID } from './lib/local-api.mjs';
import { restoreOntologyModel } from '../../../../backend/src/ontology-kernel/model-projection.ts';
import { objectDraftSnapshot, formalObjectReleases } from '../../../../frontend/packages/workbench/src/services/object-publication.ts';
import { openBoundObjectReader } from '../../../../backend/src/ontology/bound-data.ts';
import { queryBoundObject } from '../../../../backend/src/ontology/object-query.ts';

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, '../../../..');
const evidenceDir = path.join(here, 'evidence');
const statePath = path.join(evidenceDir, 'fixture-published-state.json');
const KERNEL = '/metaontoos-platform/ontology-kernel-api';
const OBJECT_ID = process.env.FIXTURE_OBJECT || 'partner';
const RELEASE_VERSION = process.env.FIXTURE_VERSION || '1.2';

type Json = Record<string, unknown>;
const now = () => new Date().toISOString();
const writeJson = (name: string, value: unknown) => {
  fs.mkdirSync(evidenceDir, { recursive: true });
  const file = path.join(evidenceDir, name);
  fs.writeFileSync(file, JSON.stringify(value, null, 2));
  return file;
};
const head = (value: unknown, size = 160) => String(value ?? '').slice(0, size);

function textOf(result: { body: unknown; text: string }): string {
  if (typeof result.text === 'string' && result.text.trim()) return head(result.text, 400);
  return head(JSON.stringify(result.body), 400);
}

/** The same JSON shape `defineCollection` treats as a record. */
const records = (value: unknown): Json[] => (Array.isArray(value) ? (value.filter(v => v && typeof v === 'object') as Json[]) : []);

async function session() {
  const s = await devSession();
  return { cookie: s.cookie, account: String((s.user as Json).id) };
}

async function kernel(pathname: string, s: { cookie: string; account: string }, init: Json = {}) {
  const result = await host(`${KERNEL}${pathname}`, { cookie: s.cookie, account: s.account, ...init });
  return result;
}

async function directory(s: { cookie: string; account: string }) {
  const result = await kernel('/models', s);
  if (result.status !== 200) throw new Error(`kernel models ${result.status}: ${textOf(result)}`);
  const body = result.body as Json;
  const items = records(body.items).filter(item => item.modelId === WORKSPACE_ID);
  const drafts = items.filter(item => item.status === 'draft' && String(item.version).startsWith('auto-'));
  const draft = drafts.sort((a, b) => Number(b.revision) - Number(a.revision))[0];
  const active = (await kernel('/models/active', s)).body as Json;
  const activeVersion = String(((active.definition as Json | undefined)?.version) ?? active.version);
  return { items, draft: draft as Json | undefined, active, activeVersion };
}

async function definition(version: string, s: { cookie: string; account: string }) {
  const result = await kernel(`/models/${encodeURIComponent(WORKSPACE_ID)}/versions/${encodeURIComponent(version)}`, s);
  if (result.status !== 200) throw new Error(`kernel definition ${version} ${result.status}: ${textOf(result)}`);
  const body = result.body as Json;
  // `GET .../versions/:version` returns the stored record `{revision,status,digest,definition}`.
  return (body.definition as Json) ?? body;
}

/** Mirrors `applyObjectRelease` so the composed payload is what the kernel itself would store. */
function withRelease(source: Json, release: Json, nextRevision: number) {
  const next = structuredClone(source);
  const sections = (next.sections ?? {}) as Json;
  const log = records(sections.releases);
  log.push(release);
  sections.releases = log;
  const sourceSection = (sections.source ?? {}) as Json;
  sourceSection.releases = structuredClone(log);
  delete (sourceSection as Json).snapshot;
  sections.source = sourceSection;
  sections.snapshot = { revision: nextRevision, updatedAt: now() };
  next.sections = sections;
  return next;
}

function saveModelCommand(payload: Json, expectedRevision: number, operationId: string) {
  return { operationId, expectedRevision, kind: 'saveModel', payload };
}

/** The kernel accepts exactly these five top-level keys for saveModel. */
function saveModelPayload(def: Json) {
  return { modelId: def.modelId, version: def.version, objectTypes: def.objectTypes, relationTypes: def.relationTypes, sections: def.sections };
}

function fixtureRelease(model: Json, objectId: string, version: string) {
  const snapshot = objectDraftSnapshot(model as never, objectId);
  if (!snapshot) throw new Error(`对象 ${objectId} 不在当前 head 模型里`);
  const object = records((snapshot as Json).objects).find(item => item.id === objectId);
  const bindings = records((snapshot as Json).bindings).filter(item => item.objectId === objectId);
  return {
    release: {
      objectId,
      objectName: object?.name,
      objectKey: object?.key,
      version,
      note: 'verification fixture: published read path (round2 #94)',
      scope: 'object',
      publication: 'formal',
      publishedAt: now(),
      snapshot,
    },
    stat: { bindingCount: bindings.length, sourceCount: records((snapshot as Json).sources).length },
  };
}

function snapshotFor(def: Json) {
  const model = restoreOntologyModel(def as never) as unknown as Json;
  return {
    model,
    snapshot: { schemaVersion: 1, revision: Number((def.sections as Json).snapshot && ((def.sections as Json).snapshot as Json).revision) || 1, source: 'kernel', updatedAt: now(), model },
  };
}

/** Stub transaction: a throw proves the inline read path never touches the database. */
const noDb = {
  execute() {
    throw new Error('UNEXPECTED_DB_ACCESS');
  },
};

async function liveQuery(s: { cookie: string; account: string }, query: Json) {
  const result = await host('/metaontoos-platform/ontology-api/objects/query', {
    cookie: s.cookie,
    account: s.account,
    method: 'POST',
    body: { request: query },
  });
  const body = result.body as Json;
  return {
    status: result.status,
    code: (body?.code as string) ?? null,
    message: (body?.message as string) ?? null,
    totalRows: body?.totalRows ?? null,
    rowCount: Array.isArray(body?.rows) ? body.rows.length : null,
    modelVersion: body?.modelVersion ?? null,
  };
}

async function realTransaction<T>(fn: (tx: unknown) => Promise<T>): Promise<T> {
  const config = loadConfig();
  const require = createRequire(path.join(repoRoot, 'backend', 'package.json'));
  const postgres = require('postgres');
  const { drizzle } = require('drizzle-orm/postgres-js');
  const client = postgres(config.databaseUrl, { max: 1, onnotice() {} });
  const db = drizzle(client);
  try {
    return await db.transaction(async (tx: unknown) => {
      await (tx as { execute: (q: unknown) => Promise<unknown> }).execute(
        `select set_config('metaontoos.workspace_id', '${WORKSPACE_ID}', true), set_config('metaontoos.operator_id', '${config.operatorId}', true)`,
      );
      return fn(tx);
    });
  } finally {
    await client.end({ timeout: 5 });
  }
}

async function readPublished(
  s: { cookie: string; account: string },
  def: Json,
  objectId: string,
  options: { version?: string; tx?: unknown } = {},
) {
  const { model, snapshot } = snapshotFor(def);
  const releases = formalObjectReleases(model as never, objectId) as unknown[];
  const context = { scope: { workspaceId: WORKSPACE_ID }, snapshot, assertDataRead: async () => {}, assertActive: () => {} };
  const selection = { objectId, mode: 'published' as const, ...(options.version ? { version: options.version } : {}) };
  const attempt = async (tx: unknown) => {
    const reader = await openBoundObjectReader(tx as never, context as never, selection as never);
    const query = { objectId, mode: 'published', page: 1, pageSize: 10, ...(options.version ? { version: options.version } : {}) };
    const response = await queryBoundObject(reader, query as never) as unknown as Json;
    return {
      resolvedReleases: releases.length,
      modelVersion: response.modelVersion ?? null,
      totalRows: response.totalRows ?? null,
      rowCount: Array.isArray(response.rows) ? response.rows.length : null,
      fields: records(response.fields).map(field => field.id),
      sourceKinds: records(response.evidence).length ? records(response.evidence).map(e => e.kind ?? e.code) : [],
      sources: records(reader.sources).map(source => ({ key: source.key, kind: source.kind, status: source.status, totalRows: source.totalRows, error: source.error })),
    };
  };
  try {
    return { ok: true, ...(await attempt(options.tx ?? noDb)) };
  } catch (error) {
    const e = error as Json & Error;
    return { ok: false, code: (e.code as string) ?? null, status: (e.status as number) ?? null, message: head(e.message) };
  }
}

async function inspect() {
  const s = await session();
  const { draft, active, items, activeVersion } = await directory(s);
  if (!draft) throw new Error('内核里没有 auto-* 草稿 head');
  const headVersion = String(draft.version);
  const headDefinition = await definition(headVersion, s);
  const activeDefinition = await definition(activeVersion, s);
  const headModel = restoreOntologyModel(headDefinition as never) as unknown as Json;
  const activeModel = restoreOntologyModel(activeDefinition as never) as unknown as Json;
  const headReleases = formalObjectReleases(headModel as never) as unknown[];
  const activeReleases = formalObjectReleases(activeModel as never) as unknown[];
  const perObject = (releases: unknown[], objectId: string) => (releases as Json[]).filter(r => r.objectId === objectId);
  return { s, draft, active, items, headVersion, headDefinition, activeDefinition, headModel, activeModel, headReleases, activeReleases, perObject };
}

async function cmdStatus() {
  const state = await inspect();
  const target = OBJECT_ID;
  const summarize = (releases: Json[]) => releases.map(release => ({
    version: release.version,
    deleted: release.deleted === true,
    bindings: records((release.snapshot as Json)?.bindings).length,
    sources: records((release.snapshot as Json)?.sources).length,
    publishedAt: release.publishedAt,
  }));
  const result = {
    generatedAt: now(),
    workspaceId: WORKSPACE_ID,
    kernel: { headVersion: state.headVersion, headRevision: state.draft.revision, headReleases: state.headReleases.length, activeVersion: state.activeVersion, activeRevision: (state.active as Json).revision, activeReleases: state.activeReleases.length },
    target,
    headReleasesForTarget: summarize(state.perObject(state.headReleases, target)),
    activeReleasesForTarget: summarize(state.perObject(state.activeReleases, target)),
    live: {
      draft: await liveQuery(state.s, { objectId: target, mode: 'draft', page: 1, pageSize: 3 }),
      published: await liveQuery(state.s, { objectId: target, mode: 'published', page: 1, pageSize: 3 }),
    },
  };
  const file = writeJson('fixture-published-status.json', result);
  console.log(JSON.stringify(result, null, 2));
  console.error(`evidence: ${path.relative(repoRoot, file)}`);
  return result;
}

async function cmdPlan() {
  const state = await inspect();
  const { s, headVersion, headDefinition, activeDefinition } = state;
  const target = OBJECT_ID;

  // 1. Baseline: what the live instance answers, and which release each read resolves.
  const liveDraft = await liveQuery(s, { objectId: target, mode: 'draft', page: 1, pageSize: 3 });
  const livePublished = await liveQuery(s, { objectId: target, mode: 'published', page: 1, pageSize: 3 });
  const livePinned = await liveQuery(s, { objectId: target, mode: 'published', version: RELEASE_VERSION, page: 1, pageSize: 3 });

  // 2. Offline reproduction of the live failure on the unmodified head definition.
  const headOffline = await readPublished(s, headDefinition, target);
  const activeOffline = await readPublished(s, activeDefinition, target);

  // 3. Compose the minimal fixture: one formal release built by the product's own
  //    objectDraftSnapshot(), injected into the release log of the model that reads resolve.
  const { release, stat } = fixtureRelease(state.headModel, target, RELEASE_VERSION);
  const nextDefinition = withRelease(headDefinition, release as Json, Number(state.draft.revision) + 1);
  const nextHead = await readPublished(s, nextDefinition, target);
  const nextHeadPinned = await readPublished(s, nextDefinition, target, { version: RELEASE_VERSION });

  // 4. Prove the *active* model also cannot serve this object: its release log has no target.
  const activeModelReleases = state.perObject(state.activeReleases, target);

  // 5. Size accounting for the official write channel (kernel request limit is 256 KiB).
  const command = saveModelCommand(saveModelPayload(nextDefinition), Number(state.draft.revision), '00000000-0000-4000-8000-000000000000');
  const bytes = {
    definition: Buffer.byteLength(JSON.stringify(nextDefinition)),
    command: Buffer.byteLength(JSON.stringify(command)),
    kernelLimit: 256 * 1024,
    routeBodyLimit: 256 * 1024,
  };

  const verdict = {
    // A formal release in the model that `mode=published` resolves is sufficient to answer 200/rows.
    fixtureSufficientOffline: nextHead.ok === true,
    livePublishedWorks: livePublished.status === 200,
    headHasTargetRelease: state.perObject(state.headReleases, target).length > 0,
    activeHasTargetRelease: activeModelReleases.length > 0,
    writeChannelBlocked: bytes.command > bytes.kernelLimit,
    liveFailureIsMissingRelease: headOffline.ok === false && livePublished.status !== 200,
  };

  const result = {
    generatedAt: now(),
    mode: 'plan',
    objectId: target,
    releaseVersion: RELEASE_VERSION,
    kernel: {
      headVersion,
      headRevision: state.draft.revision,
      headReleaseCount: state.headReleases.length,
      activeVersion: state.activeVersion,
      activeRevision: (state.active as Json).revision,
      activeReleaseCount: state.activeReleases.length,
      targetReleasesInHead: state.perObject(state.headReleases, target).map(r => r.version),
      targetReleasesInActive: activeModelReleases.map(r => r.version),
    },
    live: { draft: liveDraft, published: livePublished, pinned: livePinned },
    offline: { head: headOffline, active: activeOffline },
    fixture: {
      snapshot: stat,
      offlineHead: nextHead,
      offlineHeadPinned: nextHeadPinned,
      sizes: bytes,
      writeBlocked: bytes.command > bytes.kernelLimit ? 'kernel command limit 256 KiB exceeded' : null,
    },
    verdict,
    conclusion: verdict.fixtureSufficientOffline
      ? '读取路径本身可用：只要 published 解析到的模型里有正式 release，就返回 200 行；本次失败是该模型没有 release，而不是夹具缺失或来源失效。'
      : '注入 release 后读取仍失败，需进一步排查来源层。',
  };
  const file = writeJson('fixture-published-plan.json', result);
  console.log(JSON.stringify(result, null, 2));
  console.error(`evidence: ${path.relative(repoRoot, file)}`);
  return result;
}

async function cmdApply({ keep = false } = {}) {
  const state = await inspect();
  const target = OBJECT_ID;
  const { s, headVersion, headDefinition } = state;
  // Fresh state file each run; a stale one means a previous apply was not rolled back.
  if (fs.existsSync(statePath)) {
    const previous = JSON.parse(fs.readFileSync(statePath, 'utf8').replace(/^\uFEFF/, '')) as Json;
    if (!previous.rolledBack) throw new Error(`发现未回滚的夹具状态：${path.relative(repoRoot, statePath)}，先执行 rollback`);
    fs.rmSync(statePath);
  }
  const { release, stat } = fixtureRelease(state.headModel, target, RELEASE_VERSION);
  const nextDefinition = withRelease(headDefinition, release as Json, Number(state.draft.revision) + 1);
  const payload = saveModelPayload(nextDefinition);
  const command = saveModelCommand(payload, Number(state.draft.revision), crypto.randomUUID());
  const bytes = Buffer.byteLength(JSON.stringify(command));

  const before = {
    headVersion,
    headRevision: state.draft.revision,
    headReleases: state.headReleases.length,
    targetReleasesInHead: state.perObject(state.headReleases, target).map(r => r.version),
    livePublished: await liveQuery(s, { objectId: target, mode: 'published', page: 1, pageSize: 3 }),
  };
  const response = await kernel('/commands', s, { method: 'POST', body: command, timeout: 120000 });
  const body = response.body as Json;
  const applied = response.status === 200 && body?.state === 'committed';
  const outcome = {
    generatedAt: now(),
    mode: 'apply',
    objectId: target,
    releaseVersion: RELEASE_VERSION,
    commandBytes: bytes,
    limits: { kernel: 256 * 1024, route: 256 * 1024 },
    request: { kind: 'saveModel', expectedRevision: Number(state.draft.revision), headVersion },
    before,
    response: { status: response.status, state: body?.state ?? null, code: body?.code ?? null, message: head(body?.message ?? response.text, 300) },
    applied,
    fixtureSnapshot: stat,
    releaseDigestSource: 'objectDraftSnapshot(headModel, objectId)',
  };
  let file = writeJson('fixture-published-apply.json', outcome);
  console.log(JSON.stringify(outcome, null, 2));

  if (!applied) {
    outcome.verdict = '官方写通道拒绝创建 published 夹具（见 response），夹具未能落库；plan 已证明读取侧不是夹具缺失。';
    file = writeJson('fixture-published-apply.json', outcome);
    console.error(`evidence: ${path.relative(repoRoot, file)}`);
    return outcome;
  }

  // Applied: capture the original definition so rollback is exact, verify live, then revert.
  fs.writeFileSync(statePath, JSON.stringify({ generatedAt: now(), objectId: target, releaseVersion: RELEASE_VERSION, headVersion, previousDefinition: headDefinition, previousRevision: Number(state.draft.revision), appliedRevision: Number(state.draft.revision) + 1, rolledBack: false }, null, 2));
  outcome.after = await liveQuery(s, { objectId: target, mode: 'published', page: 1, pageSize: 3 });
  outcome.afterPinned = await liveQuery(s, { objectId: target, mode: 'published', version: RELEASE_VERSION, page: 1, pageSize: 3 });
  file = writeJson('fixture-published-apply.json', outcome);
  console.log(JSON.stringify({ applied: true, after: outcome.after, state: path.relative(repoRoot, statePath) }, null, 2));
  if (!keep) {
    const rolled = await rollback(state.s);
    outcome.rollback = rolled;
    file = writeJson('fixture-published-apply.json', outcome);
    console.error(`auto rollback: ${JSON.stringify(rolled)}`);
  }
  console.error(`evidence: ${path.relative(repoRoot, file)}`);
  return outcome;
}

async function rollback(s?: { cookie: string; account: string }) {
  const owner = s ?? (await session());
  const saved = JSON.parse(fs.readFileSync(statePath, 'utf8').replace(/^\uFEFF/, '')) as Json;
  if (saved.rolledBack) return { rolledBack: true, already: true };
  const current = await definition(String(saved.headVersion), owner);
  const currentRevision = Number((current as Json).revision);
  const payload = saveModelPayload(saved.previousDefinition as Json);
  const command = saveModelCommand(payload, Number(saved.expectedRevisionAfterApply ?? saved.appliedRevision), crypto.randomUUID());
  const response = await kernel('/commands', owner, { method: 'POST', body: command, timeout: 120000 });
  const applied = response.status === 200 && (response.body as Json)?.state === 'committed';
  const result = {
    generatedAt: now(),
    mode: 'rollback',
    headVersion: saved.headVersion,
    expectedRevision: command.expectedRevision,
    response: { status: response.status, state: (response.body as Json)?.state ?? null, code: (response.body as Json)?.code ?? null, message: head((response.body as Json)?.message ?? response.text, 300) },
    currentRevision,
    restored: applied,
  };
  if (applied) {
    saved.rolledBack = true;
    saved.rolledBackAt = now();
    fs.writeFileSync(statePath, JSON.stringify(saved, null, 2));
    result.after = await liveQuery(owner, { objectId: String(saved.objectId), mode: 'published', page: 1, pageSize: 3 });
  }
  const file = writeJson('fixture-published-rollback.json', result);
  console.log(JSON.stringify(result, null, 2));
  console.error(`evidence: ${path.relative(repoRoot, file)}`);
  return result;
}

const command = process.argv[2] ?? 'plan';
const keep = process.argv.includes('--keep');
try {
  if (command === 'plan') await cmdPlan();
  else if (command === 'status') await cmdStatus();
  else if (command === 'apply') await cmdApply({ keep });
  else if (command === 'rollback') await rollback();
  else {
    console.error('用法: fixture-published.ts <plan|apply|status|rollback> [--keep]');
    process.exitCode = 2;
  }
} catch (error) {
  const failure = { generatedAt: now(), command, error: String((error as Error)?.stack ?? error) };
  const file = writeJson(`fixture-published-${command}-error.json`, failure);
  console.error(JSON.stringify(failure, null, 2));
  console.error(`evidence: ${path.relative(repoRoot, file)}`);
  process.exitCode = 1;
}
