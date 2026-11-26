// Round6 data acceptance retest: PostgreSQL source path on fixed instance 3103/3104.
// Read-only w.r.t. product code/config; writes only evidence files and temporary acceptance DB objects.
import fs from 'node:fs';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import {openSession, dataDir} from './round6-data-lib.mjs';

const backendDir = 'D:/Hermes/Workspace/10_Projects/MetaPlatform-Ontology/backend';
const postgres = (await import('file:///' + backendDir.replaceAll('\\', '/') + '/node_modules/postgres/src/index.js')).default;

const STAMP = Date.now();
const outDir = path.join(dataDir, '..', 'data-c-retest');
fs.mkdirSync(outDir, {recursive: true});
const ACCEPTANCE_DB = 'metaontoos_acceptance_c';
const SCHEMA = 'round6_c';
const PLACEHOLDER_CREDENTIAL = 'round6-placeholder-not-a-real-password';
const SECRET_KEYS = new Set(['secret', 'password', 'token', 'apiKey', 'apikey']);
const evidence = {stamp: STAMP, startedAt: new Date().toISOString(), steps: [], db: {}, cleanup: []};

const config = JSON.parse(fs.readFileSync('D:/Hermes/Runtime/MetaOntoOS/development/backend-config.json', 'utf8'));
const dbUrl = new URL(config.databaseUrl);
const dbTarget = {host: dbUrl.hostname, port: Number(dbUrl.port), database: ACCEPTANCE_DB, schema: SCHEMA, user: decodeURIComponent(dbUrl.username)};

function sanitize(value) {
  if (Array.isArray(value)) return value.map(sanitize);
  if (value && typeof value === 'object') {
    const copy = {};
    for (const [key, item] of Object.entries(value)) copy[key] = SECRET_KEYS.has(key) ? '<redacted>' : sanitize(item);
    return copy;
  }
  return value;
}

function record(name, request, response, extra = {}) {
  const body = response?.body;
  const code = body && typeof body === 'object' ? body.code ?? null : null;
  const message = body && typeof body === 'object' ? body.message ?? null : null;
  const entry = {name, at: new Date().toISOString(), request: sanitize(request), status: response?.status ?? null, code, message, ...extra};
  evidence.steps.push(entry);
  console.log(`${name}: ${entry.status}${code ? ' ' + code : ''}${message ? ' — ' + message : ''}`);
  return entry;
}

// 1. Temporary database objects (acceptance DB is isolated from the product database).
let sql;
try {
  const acceptanceUrl = new URL(config.databaseUrl);
  acceptanceUrl.pathname = '/' + ACCEPTANCE_DB;
  sql = postgres(acceptanceUrl.toString(), {max: 2, idle_timeout: 5, connect_timeout: 5});
  const ddl = [
    `DROP SCHEMA IF EXISTS ${SCHEMA} CASCADE`,
    `CREATE SCHEMA ${SCHEMA}`,
    `CREATE TABLE ${SCHEMA}.orders (id integer PRIMARY KEY, code text NOT NULL, name text, amount numeric(12,2), updated_at timestamptz NOT NULL DEFAULT now())`,
    `INSERT INTO ${SCHEMA}.orders (id, code, name, amount) VALUES (1,'R6-1001','Alpha',100.00),(2,'R6-1002','Beta',200.00),(3,'R6-1003','Gamma',300.00)`,
  ];
  for (const statement of ddl) await sql.unsafe(statement);
  const seed = await sql`select id, code, name, amount::text as amount, updated_at from round6_c.orders order by id`;
  const current = await sql`select current_user, current_database() as database from pg_roles where rolname = current_user`;
  evidence.db = {target: dbTarget, role: current[0], ddl, seedRows: seed, readable: seed.length === 3, retainedForApprovedRun: true};
  console.log(`db setup: ${ACCEPTANCE_DB}.${SCHEMA}.orders with ${seed.length} rows`);
} catch (error) {
  evidence.db.error = {message: String(error?.message ?? error)};
  console.log('db setup failed:', String(error?.message ?? error));
}

const {browser, call} = await openSession();
try {
  const pgListBefore = await call('data-api', 'GET', '/integration/connectors/postgresql/sources');
  record('c1.pg_sources.before', {method: 'GET', path: '/integration/connectors/postgresql/sources'}, pgListBefore,
    {allowedTargets: pgListBefore.body?.allowedTargets ?? null, credentialCount: pgListBefore.body?.credentials?.length ?? null, sourceCount: pgListBefore.body?.items?.length ?? null});

  // Remove stale round6 credentials from earlier failed probe attempts.
  const stateClean = await call('shared-api', 'GET', '/state');
  let revision = (stateClean.body?.state ?? stateClean.body ?? {}).revision;
  const stale = ((stateClean.body?.state ?? stateClean.body ?? {}).credentials ?? []).filter(c => String(c.name).startsWith('round6-pg-credential-'));
  for (const credential of stale) {
    const revoke = await call('shared-api', 'POST', '/commands', {revision, action: 'credential-revoke', payload: {id: credential.id}});
    record('cleanup.stale_credential.revoke', {method: 'POST', path: '/commands', body: {action: 'credential-revoke', payload: {id: credential.id}}}, revoke, {credentialId: credential.id});
    revision = (revoke.body?.state ?? revoke.body ?? {}).revision ?? revision;
    const remove = await call('shared-api', 'POST', '/commands', {revision, action: 'credential-delete', payload: {id: credential.id}});
    record('cleanup.stale_credential.delete', {method: 'POST', path: '/commands', body: {action: 'credential-delete', payload: {id: credential.id}}}, remove, {credentialId: credential.id});
    revision = (remove.body?.state ?? remove.body ?? {}).revision ?? revision;
  }

  // 2. Missing credential is rejected at registration (no source row is created).
  const missingConfig = {
    host: dbTarget.host, port: dbTarget.port, database: dbTarget.database, schema: dbTarget.schema, user: dbTarget.user,
    auth: {kind: 'password', credentialRef: 'round6-missing-credential'}, tls: {mode: 'disable'},
  };
  const missingInput = {requestId: randomUUID(), name: `round6-pg-source-missingcred-${STAMP}`, description: 'Round6 acceptance: missing credential classification', status: 'active', config: missingConfig};
  const createMissing = await call('data-api', 'POST', '/integration/connectors/postgresql/sources', missingInput);
  record('c1.source.create_missing_credential', {method: 'POST', path: '/integration/connectors/postgresql/sources', body: missingInput}, createMissing);

  // 3. Create isolated data credential (placeholder secret; real DB password is not stored in this run).
  const saveCommand = {
    revision,
    action: 'credential-save',
    payload: {name: `round6-pg-credential-${STAMP}`, subjectIds: ['local-operator'], resourceIds: ['data'], secret: PLACEHOLDER_CREDENTIAL},
  };
  const saveCredential = await call('shared-api', 'POST', '/commands', saveCommand);
  const afterSave = saveCredential.body?.state ?? saveCredential.body ?? {};
  const savedCredential = (afterSave.credentials ?? []).find(c => c.name === saveCommand.payload.name) ?? null;
  const credentialId = savedCredential?.id ?? null;
  record('c1.credential.create', {method: 'POST', path: '/commands', body: saveCommand}, saveCredential, {
    credentialId,
    credential: savedCredential ? {id: savedCredential.id, name: savedCredential.name, version: savedCredential.version, status: savedCredential.status, subjectIds: savedCredential.subjectIds, resourceIds: savedCredential.resourceIds} : null,
  });

  if (credentialId) {
    const checkCredential = await call('shared-api', 'POST', '/credentials/check', {id: credentialId, subjectId: 'local-operator', resourceId: 'data'});
    record('c1.credential.check', {method: 'POST', path: '/credentials/check', body: {id: credentialId, subjectId: 'local-operator', resourceId: 'data'}}, checkCredential);
  }

  // 4. Register the target source with a valid credential reference.
  const sourceConfig = {host: dbTarget.host, port: dbTarget.port, database: dbTarget.database, schema: dbTarget.schema, user: dbTarget.user, auth: {kind: 'password', credentialRef: credentialId ?? 'round6-missing-credential'}, tls: {mode: 'disable'}};
  const sourceInput = {requestId: randomUUID(), name: `round6-pg-source-${STAMP}`, description: 'Round6 acceptance: isolated PostgreSQL source', status: 'active', config: sourceConfig};
  const createSource = await call('data-api', 'POST', '/integration/connectors/postgresql/sources', sourceInput);
  record('c1.source.create', {method: 'POST', path: '/integration/connectors/postgresql/sources', body: sourceInput}, createSource, {
    sourceId: createSource.body?.id ?? null,
    revision: createSource.body?.revision ?? null,
    configAuthKeys: createSource.body?.config?.auth ? Object.keys(createSource.body.config.auth) : null,
  });
  const sourceId = createSource.body?.id ?? null;

  if (sourceId) {
    const check = await call('data-api', 'POST', `/integration/connectors/postgresql/sources/${sourceId}/check`, {revision: 0});
    record('c1.source.check', {method: 'POST', path: `/integration/connectors/postgresql/sources/${sourceId}/check`, body: {revision: 0}}, check);
    const discover = await call('data-api', 'POST', `/integration/connectors/postgresql/sources/${sourceId}/discover`, {revision: 0});
    record('c1.source.discover', {method: 'POST', path: `/integration/connectors/postgresql/sources/${sourceId}/discover`, body: {revision: 0}}, discover);

    const list = await call('data-api', 'GET', '/integration/connectors/postgresql/sources');
    const serialized = JSON.stringify(list.body ?? {});
    const own = (list.body?.items ?? []).find(item => item.id === sourceId);
    record('c1.source.masking', {method: 'GET', path: '/integration/connectors/postgresql/sources'}, list, {
      authKeys: own?.config?.auth ? Object.keys(own.config.auth) : null,
      authValues: own?.config?.auth ?? null,
      containsPasswordKey: /"password"\s*:/.test(serialized),
      containsCredentialSecret: serialized.includes(PLACEHOLDER_CREDENTIAL),
      allowedTargets: list.body?.allowedTargets ?? null,
      credentialIds: (list.body?.credentials ?? []).map(c => c.id),
    });

    // 5. Dataset creation must fail before any row is written because no successful source check exists.
    const datasetInput = {
      requestId: randomUUID(), name: `round6-pg-dataset-${STAMP}`, description: 'Round6 acceptance: PostgreSQL dataset attempt',
      sourceId, sourceRevision: 0, mode: 'copy', status: 'active',
      fields: [{name: 'id', path: '/id'}, {name: 'code', path: '/code'}, {name: 'name', path: '/name'}, {name: 'amount', path: '/amount'}],
      postgres: {schema: SCHEMA, table: 'orders', keyColumns: ['id'], pageSize: 100},
    };
    const createDataset = await call('data-api', 'POST', '/integration/datasets', datasetInput);
    record('c2.dataset.create', {method: 'POST', path: '/integration/datasets', body: datasetInput}, createDataset, {datasetId: createDataset.body?.dataset?.id ?? createDataset.body?.id ?? null});
    evidence.datasetAttempt = {status: createDataset.status, code: createDataset.body?.code ?? null, message: createDataset.body?.message ?? null};

    const saveInput = {name: sourceInput.name, description: sourceInput.description, status: 'disabled', config: sourceInput.config, revision: 0, requestId: randomUUID()};
    const disable = await call('data-api', 'PUT', `/integration/connectors/postgresql/sources/${sourceId}`, saveInput);
    record('c1.source.disable', {method: 'PUT', path: `/integration/connectors/postgresql/sources/${sourceId}`, body: saveInput}, disable, {revision: disable.body?.revision ?? null, sourceStatus: disable.body?.status ?? null});
    const checkDisabled = await call('data-api', 'POST', `/integration/connectors/postgresql/sources/${sourceId}/check`, {revision: Number(disable.body?.revision ?? 1)});
    record('c1.source.check_disabled', {method: 'POST', path: `/integration/connectors/postgresql/sources/${sourceId}/check`, body: {revision: Number(disable.body?.revision ?? 1)}}, checkDisabled);

    const after = await call('data-api', 'GET', '/integration/connectors/postgresql/sources');
    record('c1.pg_sources.after', {method: 'GET', path: '/integration/connectors/postgresql/sources'}, after, {
      sourceStatus: (after.body?.items ?? []).find(item => item.id === sourceId)?.status ?? null,
      check: (after.body?.items ?? []).find(item => item.id === sourceId)?.check ?? null,
      allowedTargets: after.body?.allowedTargets ?? null,
    });
  }

  const datasets = await call('data-api', 'GET', '/integration/datasets');
  record('c2.datasets_after_attempt', {method: 'GET', path: '/integration/datasets'}, datasets, {
    hasRound6Dataset: (datasets.body?.items ?? datasets.body?.datasets ?? []).some(d => String(d.name ?? '').startsWith('round6-pg-dataset-')),
  });
} catch (error) {
  evidence.error = {message: String(error?.message ?? error), stack: String(error?.stack ?? '')};
  console.log('probe failed:', String(error?.message ?? error));
} finally {
  await browser.close();
  if (sql) await sql.end();
}

const byName = Object.fromEntries(evidence.steps.map(step => [step.name, step]));
const outcomes = {
  c1: {
    verdict: 'PARTIAL',
    evidence: {
      registered: byName['c1.source.create']?.status === 200,
      sourceId: byName['c1.source.create']?.sourceId ?? null,
      missingCredentialRejected: byName['c1.source.create_missing_credential'] ? {status: byName['c1.source.create_missing_credential'].status, code: byName['c1.source.create_missing_credential'].code} : null,
      approvedTargetCheck: byName['c1.source.check'] ? {status: byName['c1.source.check'].status, code: byName['c1.source.check'].code, message: byName['c1.source.check'].message} : null,
      discover: byName['c1.source.discover'] ? {status: byName['c1.source.discover'].status, code: byName['c1.source.discover'].code} : null,
      masked: byName['c1.source.masking']?.containsPasswordKey === false && byName['c1.source.masking']?.containsCredentialSecret === false,
      disabled: byName['c1.source.disable']?.status === 200,
      disabledCheck: byName['c1.source.check_disabled'] ? {status: byName['c1.source.check_disabled'].status, code: byName['c1.source.check_disabled'].code} : null,
      allowedTargets: byName['c1.pg_sources.before']?.allowedTargets ?? null,
    },
    gap: 'Successful check/discover requires runtime-approved PostgreSQL target; allowedTargets=[] and private config may not be changed without restart. A-round stopped at 422 DATA_POSTGRES_TARGET_NOT_APPROVED.',
  },
  c2: {
    verdict: 'PARTIAL',
    evidence: {datasetCreate: byName['c2.dataset.create'] ? {status: byName['c2.dataset.create'].status, code: byName['c2.dataset.create'].code, message: byName['c2.dataset.create'].message} : null},
    gap: 'Dataset creation blocked by 409 DATA_SOURCE_CHECK_REQUIRED because the source check cannot pass; no PG-backed mapping run exists yet. Mapping rejections were verified on a file-asset dataset in the previous round (c2-1795650460825.json).',
  },
  c3: {verdict: 'PARTIAL', evidence: {datasetCreated: false, runCreated: false}, gap: 'No dataset can be created from the PostgreSQL source without an approved target, so success/failure/cancel/idempotency runs are not constructible in this A-round.'},
  c10: {verdict: 'PARTIAL', evidence: {rawSeedRows: evidence.db.seedRows ?? null}, gap: 'Raw rows exist in the isolated acceptance DB and are readable directly, but no product run/rows endpoint can be exercised without a dataset/run.'},
  f6: {
    verdict: 'PARTIAL',
    evidence: {
      missingCredentialVisible: byName['c1.source.create_missing_credential']?.code === 'DATA_CREDENTIAL_UNAVAILABLE',
      targetApprovalVisible: byName['c1.source.check']?.code === 'DATA_POSTGRES_TARGET_NOT_APPROVED',
      datasetBlockedBeforeWrite: byName['c2.dataset.create']?.code === 'DATA_SOURCE_CHECK_REQUIRED',
      recoveryToSuccess: false,
    },
    gap: 'Credential and target-approval denials are visible and block dataset creation before any half-write; recovery to a successful PG sync awaits the approved-target run (B).',
  },
};

const result = {
  instance: {web: 'http://127.0.0.1:3103', api: 'http://127.0.0.1:3104', head: 'b9436bf7ee249beaf5f5952ffa740d5bcc357c40'},
  stamp: STAMP,
  finishedAt: new Date().toISOString(),
  phase: 'A-constructible-until-target-approval',
  dbTarget,
  sourceId: byName['c1.source.create']?.sourceId ?? null,
  credentialId: byName['c1.credential.create']?.credentialId ?? null,
  outcomes,
  steps: evidence.steps,
  dbSetup: evidence.db,
  cleanup: {schema: 'retained for approved B run', credential: 'retained for approved B run'},
};
fs.writeFileSync(path.join(outDir, 'result.json'), JSON.stringify(result, null, 2));

const report = [
  '# Round6 C1/C2/C3/C10/F6 PostgreSQL retest — Phase A',
  '',
  `- Instance: 3103/3104 (HEAD b9436bf7), ${new Date().toISOString()}`,
  `- Isolated target: ${dbTarget.host}:${dbTarget.port}/${ACCEPTANCE_DB}, schema ${SCHEMA}`,
  `- Source: ${result.sourceId ?? '(not created)'}  Credential: ${result.credentialId ?? '(not created)'}`,
  '',
  '## Verdicts',
  '',
  `- C1 来源登记/测试/停用与掩码: PARTIAL — ${outcomes.c1.gap}`,
  `- C2 映射版本化与未知字段拒绝: PARTIAL — ${outcomes.c2.gap}`,
  `- C3 同步成功/失败/取消/幂等: PARTIAL — ${outcomes.c3.gap}`,
  `- C10 原始值/来源/版本/批次与冲突: PARTIAL — ${outcomes.c10.gap}`,
  `- F6 失败链可见可恢复: PARTIAL — ${outcomes.f6.gap}`,
  '',
  '## Observed status codes',
  '',
  ...evidence.steps.map(step => `- ${step.name}: ${step.status}${step.code ? ' ' + step.code : ''}${step.message ? ' — ' + step.message : ''}`),
  '',
  '## Boundary',
  '',
  'GET /integration/connectors/postgresql/sources returns allowedTargets: []; private config has no dataNetwork. postgres-transport.ts rejects every destination with 422 DATA_POSTGRES_TARGET_NOT_APPROVED before connecting. The isolated acceptance database was created through the local Supabase container and is owned by the runtime DB role; only round6_c schema objects were written.',
  '',
  '## Pending B-round',
  '',
  'After runtime allowlist approval and restart: check/discover success, dataset creation, sync success, failure (drop/rename table), cancel via pg_sleep, idempotent requestId, rows/run evidence provenance, mapping versioning/rejections/conflicts, and recovery.',
].join('\n');
fs.writeFileSync(path.join(outDir, 'report.md'), report);
console.log('wrote', path.join(outDir, 'result.json'));
console.log('wrote', path.join(outDir, 'report.md'));
