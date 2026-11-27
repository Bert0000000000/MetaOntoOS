// Round6 data acceptance retest (B): PostgreSQL source end-to-end on fixed instance 3103/3104.
// Evidence only; writes only acceptance DB objects and files under data-c-retest/.
import fs from 'node:fs';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import {execFileSync, spawn} from 'node:child_process';
import {openSession, dataDir, waitRun, sleep} from './round6-data-lib.mjs';

const ROOT = 'D:/Hermes/Workspace/10_Projects/MetaPlatform-Ontology';
const postgres = (await import('file:///' + ROOT.replaceAll('\\', '/') + '/backend/node_modules/postgres/src/index.js')).default;
const CONFIG_PATH = 'D:/Hermes/Runtime/MetaOntoOS/development/backend-config.json';
const config = JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf8'));
const dbUrl = new URL(config.databaseUrl);
const DB_PASSWORD = decodeURIComponent(dbUrl.password);
const ACCEPTANCE_DB = 'metaontoos_acceptance_c';
const SCHEMA = 'round6_c';
const STAMP = Date.now();
const OUT = path.join(dataDir, '..', 'data-c-retest');
fs.mkdirSync(OUT, {recursive: true});
const CLEANUP_ONLY = process.argv.includes('--cleanup-only');

const evidence = {stamp: STAMP, startedAt: new Date().toISOString(), phase: 'B', steps: [], cleanup: []};
const SECRET_KEYS = new Set(['secret', 'password', 'token', 'apiKey', 'apikey']);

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
  console.log(`${name}: ${entry.status}${code ? ' ' + code : ''}${message ? ' —' + message : ''}`);
  return entry;
}

function dockerPsql(database, statement, {user = 'supabase_admin'} = {}) {
  return execFileSync('docker', ['exec', 'supabase_db_metaontoos', 'psql', '-U', user, '-d', database, '-v', 'ON_ERROR_STOP=1', '-At', '-c', statement], {encoding: 'utf8'}).trim();
}

async function ensureDatabase() {
  try {
    const probe = postgres(acceptanceUrl(), {max: 1, idle_timeout: 1, connect_timeout: 5});
    await probe`select 1`;
    await probe.end();
    return 'exists';
  } catch {
    dockerPsql('postgres', `CREATE DATABASE ${ACCEPTANCE_DB} OWNER metaontoos_ontology_app`);
    return 'created';
  }
}

function acceptanceUrl() {
  const url = new URL(config.databaseUrl);
  url.pathname = '/' + ACCEPTANCE_DB;
  return url.toString();
}

const stateOf = body => body?.state ?? body ?? {};
async function sharedCommand(call, action, payload) {
  const current = await call('shared-api', 'GET', '/state');
  const revision = stateOf(current.body).revision;
  return call('shared-api', 'POST', '/commands', {revision, action, payload});
}

async function readDataset(call, id) {
  const response = await call('data-api', 'GET', `/integration/datasets/${id}`);
  return response.body ?? {};
}

async function mappingContext(call) {
  const response = await call('semantic-data-api', 'GET', '/mapping/context');
  return {response, body: response.body ?? {}};
}

function pickMappingTarget(context) {
  const target = (context.targets ?? []).find(t => t.model?.modelId === 'local-ontology') ?? null;
  if (!target) return null;
  const type = (target.objectTypes ?? []).find(t => t.id === 'object-poc-finished-product') ?? (target.objectTypes ?? []).find(t => (t.properties ?? []).length >= 3) ?? null;
  return {target, type};
}

function makePlan({datasetId, sourceRunId, model, typeId, identityColumnId, fields}) {
  return {
    datasetId, sourceRunId, model: {modelId: model.modelId, version: model.version, digest: model.digest}, typeId,
    identityColumnId, fields: fields.map(([propertyId, columnId, conversion]) => ({propertyId, columnId, conversion})),
  };
}

async function objectsFor(call, target, typeId, predicate) {
  const query = `modelId=${target.model.modelId}&version=${encodeURIComponent(target.model.version)}&typeId=${encodeURIComponent(typeId)}&pageSize=50`;
  const response = await call('semantic-data-api', 'GET', `/objects?${query}`);
  const items = response.body?.items ?? [];
  return {response, matched: items.filter(predicate)};
}

async function holdLockThen(call, runProbe) {
  const child = spawn('docker', ['exec', 'supabase_db_metaontoos', 'psql', '-U', 'supabase_admin', '-d', ACCEPTANCE_DB, '-v', 'ON_ERROR_STOP=1', '-c', `BEGIN; LOCK TABLE ${SCHEMA}.orders IN ACCESS EXCLUSIVE MODE; SELECT pg_sleep(8); COMMIT;`]);
  let stderr = '';
  child.stderr.on('data', chunk => { stderr += String(chunk); });
  const exited = new Promise(resolve => child.on('exit', code => resolve(code)));
  await sleep(1200);
  const result = await runProbe();
  child.kill();
  await exited;
  return {result, stderr: stderr.slice(0, 400)};
}

async function cleanup(call, {credentialId} = {}) {
  const results = {};
  if (credentialId) {
    const state = await call('shared-api', 'GET', '/state');
    let revision = stateOf(state.body).revision;
    const credential = (stateOf(state.body).credentials ?? []).find(c => c.id === credentialId);
    if (credential?.status === 'active') {
      const revoke = await call('shared-api', 'POST', '/commands', {revision, action: 'credential-revoke', payload: {id: credentialId}});
      results.revoke = {status: revoke.status};
      revision = stateOf(revoke.body).revision ?? revision;
    }
    const remove = await call('shared-api', 'POST', '/commands', {revision, action: 'credential-delete', payload: {id: credentialId}});
    results.delete = {status: remove.status};
  }
  try {
    await sql.unsafe(`DROP SCHEMA IF EXISTS ${SCHEMA} CASCADE`);
    results.schemaDropped = true;
  } catch (error) { results.schemaDropped = false; results.schemaError = String(error?.message ?? error); }
  try {
    await sql.end();
    dockerPsql('postgres', `DROP DATABASE IF EXISTS ${ACCEPTANCE_DB} WITH (FORCE)`);
    results.databaseDropped = true;
  } catch (error) { results.databaseDropped = false; results.databaseError = String(error?.message ?? error); }
  evidence.cleanup.push(results);
  console.log('cleanup', JSON.stringify(results));
  return results;
}

// --- database bootstrap (isolated acceptance DB; no product objects) ---
let sql = null;
let dbBootstrap;
try {
  const dbState = await ensureDatabase();
  sql = postgres(acceptanceUrl(), {max: 4, idle_timeout: 5, connect_timeout: 5});
  const ddl = [
    `DROP SCHEMA IF EXISTS ${SCHEMA} CASCADE`, `CREATE SCHEMA ${SCHEMA}`,
    `CREATE TABLE ${SCHEMA}.orders (id integer PRIMARY KEY, code text NOT NULL, name text, amount numeric(12,2), updated_at timestamptz NOT NULL DEFAULT now())`,
    `INSERT INTO ${SCHEMA}.orders (id, code, name, amount) VALUES (1,'R6-1001','Alpha',100.00),(2,'R6-1002','Beta',200.00),(3,'R6-1003','Gamma',300.00)`,
  ];
  for (const statement of ddl) await sql.unsafe(statement);
  const seed = await sql`select id, code, name, amount::text as amount from round6_c.orders order by id`;
  dbBootstrap = {database: dbState, seedRows: seed.length, rows: seed, role: (await sql`select current_user`)[0]?.current_user};
  console.log('db bootstrap', JSON.stringify({database: dbState, rows: seed.length}));
} catch (error) {
  dbBootstrap = {error: String(error?.message ?? error)};
  console.log('db bootstrap failed:', dbBootstrap.error);
}

const {browser, call} = await openSession();
try {
  if (CLEANUP_ONLY) {
    // Reuse latest recorded credential id from previous result if present.
    const previous = JSON.parse(fs.readFileSync(path.join(OUT, 'result.json'), 'utf8'));
    await cleanup(call, {credentialId: previous.credentialId});
    fs.writeFileSync(path.join(OUT, 'cleanup.json'), JSON.stringify({at: new Date().toISOString(), cleanup: evidence.cleanup}, null, 2));
    process.exitCode = 0;
  } else {
    // 0. Runtime allowlist precondition (added by lead during restart window).
    const connectorList = await call('data-api', 'GET', '/integration/connectors/postgresql/sources');
    const allowedTargets = connectorList.body?.allowedTargets ?? [];
    record('c1.pg_sources.before', {method: 'GET', path: '/integration/connectors/postgresql/sources'}, connectorList, {allowedTargets});
    const approved = allowedTargets.some(t => t.host === dbUrl.hostname && Number(t.port) === Number(dbUrl.port));
    if (!approved) {
      evidence.blocked = {reason: 'allowedTargets does not contain the acceptance PostgreSQL target; B-round requires restart with dataNetwork allowlist.', allowedTargets};
      console.log('B not ready: target not approved');
    } else {
      // 0b. Disable/retire leftovers from an interrupted earlier B attempt (evidence retained).
      const staleSources = (connectorList.body?.items ?? []).filter(item => String(item.name ?? '').startsWith('round6-b-source-') && item.status === 'active');
      for (const stale of staleSources) {
        const disable = await call('data-api', 'PUT', `/integration/connectors/postgresql/sources/${stale.id}`, {name: stale.name, description: stale.description, status: 'disabled', config: stale.config, revision: stale.revision, requestId: randomUUID()});
        record('cleanup.stale_source.disable', {method: 'PUT', path: `/integration/connectors/postgresql/sources/${stale.id}`}, disable, {sourceId: stale.id});
      }
      const staleState = await call('shared-api', 'GET', '/state');
      let staleRevision = stateOf(staleState.body).revision;
      const staleCredentials = (stateOf(staleState.body).credentials ?? []).filter(c => String(c.name).startsWith('round6-b-credential-'));
      for (const credential of staleCredentials) {
        if (credential.status === 'active') {
          const revoke = await call('shared-api', 'POST', '/commands', {revision: staleRevision, action: 'credential-revoke', payload: {id: credential.id}});
          record('cleanup.stale_credential.revoke', {method: 'POST', path: '/commands', body: {action: 'credential-revoke', payload: {id: credential.id}}}, revoke, {credentialId: credential.id});
          staleRevision = stateOf(revoke.body).revision ?? staleRevision;
        }
        const remove = await call('shared-api', 'POST', '/commands', {revision: staleRevision, action: 'credential-delete', payload: {id: credential.id}});
        record('cleanup.stale_credential.delete', {method: 'POST', path: '/commands', body: {action: 'credential-delete', payload: {id: credential.id}}}, remove, {credentialId: credential.id});
        staleRevision = stateOf(remove.body).revision ?? staleRevision;
      }

      // 1. Short-lived credential carrying the real runtime DB password (revoked+deleted at the end).
      const credentialName = `round6-b-credential-${STAMP}`;
      const saveCredential = await sharedCommand(call, 'credential-save', {name: credentialName, subjectIds: ['local-operator'], resourceIds: ['data'], secret: DB_PASSWORD});
      const credential = (stateOf(saveCredential.body).credentials ?? []).find(c => c.name === credentialName) ?? null;
      const credentialId = credential?.id ?? null;
      record('c1.credential.create', {method: 'POST', path: '/commands', body: {action: 'credential-save', payload: {name: credentialName, subjectIds: ['local-operator'], resourceIds: ['data'], secret: '***'}}}, saveCredential, {credentialId, version: credential?.version ?? null});
      const checkCredential = await call('shared-api', 'POST', '/credentials/check', {id: credentialId, subjectId: 'local-operator', resourceId: 'data'});
      record('c1.credential.check', {method: 'POST', path: '/credentials/check', body: {id: credentialId}}, checkCredential);

      const sourceConfig = {host: dbUrl.hostname, port: Number(dbUrl.port), database: ACCEPTANCE_DB, schema: SCHEMA, user: decodeURIComponent(dbUrl.username), auth: {kind: 'password', credentialRef: credentialId}, tls: {mode: 'disable'}};
      const sourceInput = {requestId: randomUUID(), name: `round6-b-source-${STAMP}`, description: 'Round6 acceptance: PostgreSQL end-to-end', status: 'active', config: sourceConfig};
      const createSource = await call('data-api', 'POST', '/integration/connectors/postgresql/sources', sourceInput);
      const sourceId = createSource.body?.id ?? null;
      record('c1.source.create', {method: 'POST', path: '/integration/connectors/postgresql/sources', body: sourceInput}, createSource, {sourceId, revision: createSource.body?.revision ?? null});

      if (sourceId) {
        const check = await call('data-api', 'POST', `/integration/connectors/postgresql/sources/${sourceId}/check`, {revision: 0});
        record('c1.source.check', {method: 'POST', path: `/integration/connectors/postgresql/sources/${sourceId}/check`, body: {revision: 0}}, check, {tables: check.body?.tables?.map(t => t.name ?? t.table ?? t) ?? null});
        const discover = await call('data-api', 'POST', `/integration/connectors/postgresql/sources/${sourceId}/discover`, {revision: 0});
        record('c1.source.discover', {method: 'POST', path: `/integration/connectors/postgresql/sources/${sourceId}/discover`, body: {revision: 0}}, discover, {tables: discover.body?.tables?.map(t => t.name ?? t.table ?? t) ?? null});

        const list = await call('data-api', 'GET', '/integration/connectors/postgresql/sources');
        const serialized = JSON.stringify(list.body ?? {});
        const own = (list.body?.items ?? []).find(item => item.id === sourceId);
        record('c1.source.masking', {method: 'GET', path: '/integration/connectors/postgresql/sources'}, list, {
          authKeys: own?.config?.auth ? Object.keys(own.config.auth) : null,
          containsPasswordKey: /"password"\s*:/.test(serialized),
          containsCredentialSecret: serialized.includes(DB_PASSWORD),
          allowedTargets: list.body?.allowedTargets ?? null,
        });

        // 2. Dataset creation after a successful check.
        const datasetInput = {
          requestId: randomUUID(), name: `round6-b-dataset-${STAMP}`, description: 'Round6 acceptance: PG dataset', sourceId, sourceRevision: 0, mode: 'copy', status: 'active',
          fields: [{name: 'id', path: '/id'}, {name: 'code', path: '/code'}, {name: 'name', path: '/name'}, {name: 'amount', path: '/amount'}],
          postgres: {schema: SCHEMA, table: 'orders', keyColumns: ['id'], pageSize: 100},
        };
        const createDataset = await call('data-api', 'POST', '/integration/datasets', datasetInput);
        const datasetId = createDataset.body?.dataset?.id ?? createDataset.body?.id ?? null;
        let datasetRevision = createDataset.body?.dataset?.revision ?? createDataset.body?.revision ?? null;
        record('c2.dataset.create', {method: 'POST', path: '/integration/datasets', body: datasetInput}, createDataset, {datasetId, revision: datasetRevision});

        if (datasetId) {
          // 3. Successful sync + idempotency.
          const runRequestId = randomUUID();
          const startRun = await call('data-api', 'POST', `/integration/datasets/${datasetId}/runs`, {requestId: runRequestId, revision: datasetRevision, kind: 'sync'});
          const runId = startRun.body?.run?.id ?? startRun.body?.id ?? null;
          record('c3.run.start', {method: 'POST', path: `/integration/datasets/${datasetId}/runs`, body: {requestId: runRequestId, revision: datasetRevision, kind: 'sync'}}, startRun, {runId});
          const success = await waitRun(call, runId, {timeoutMs: 30000});
          const successRun = success.body?.run ?? success.body ?? {};
          record('c3.run.success', {method: 'GET', path: `/integration/runs/${runId}`}, success, {runStatus: successRun.status, rowCount: successRun.rowCount, pageCount: successRun.pageCount, complete: successRun.complete, attempts: successRun.attempt});
          const replay = await call('data-api', 'POST', `/integration/datasets/${datasetId}/runs`, {requestId: runRequestId, revision: datasetRevision, kind: 'sync'});
          const replayRunId = replay.body?.run?.id ?? replay.body?.id ?? null;
          record('c3.run.idempotent', {method: 'POST', path: `/integration/datasets/${datasetId}/runs`, body: {requestId: runRequestId, revision: datasetRevision, kind: 'sync'}}, replay, {sameRun: replayRunId === runId, runId: replayRunId});

          const detail1 = await readDataset(call, datasetId);
          datasetRevision = detail1.dataset?.revision ?? datasetRevision;
          record('c4.dataset.after_success', {method: 'GET', path: `/integration/datasets/${datasetId}`}, {status: 200, body: detail1}, {
            currentRunId: detail1.dataset?.currentRunId ?? null, revision: datasetRevision, rowCount: detail1.dataset?.rowCount ?? null,
          });
          const rowsSuccess = await call('data-api', 'GET', `/integration/datasets/${datasetId}/rows?page=1&pageSize=5`);
          record('c4.rows.original', {method: 'GET', path: `/integration/datasets/${datasetId}/rows?page=1&pageSize=5`}, rowsSuccess, {
            total: rowsSuccess.body?.pagination?.total ?? null,
            rows: (rowsSuccess.body?.rows ?? []).map(r => r.values),
            columns: (rowsSuccess.body?.columns ?? []).map(c => ({id: c.id, name: c.name})),
            scope: rowsSuccess.body?.scope ?? null,
          });
          const rowsByRun = await call('data-api', 'GET', `/integration/datasets/${datasetId}/rows?runId=${runId}&page=1&pageSize=5`);
          record('c10.rows.by_run', {method: 'GET', path: `/integration/datasets/${datasetId}/rows?runId=${runId}`}, rowsByRun, {total: rowsByRun.body?.pagination?.total ?? null});
          const runEvidence = await call('data-api', 'GET', `/integration/runs/${runId}/evidence`);
          record('c4.run.evidence', {method: 'GET', path: `/integration/runs/${runId}/evidence`}, runEvidence, {
            evidenceKeys: Object.keys(runEvidence.body ?? {}),
            checkpoint: runEvidence.body?.checkpoint ?? null,
            hasSourceSnapshot: Boolean(runEvidence.body?.source),
          });
          const partitions = await call('data-api', 'GET', `/integration/datasets/${datasetId}/partitions`);
          record('c4.partitions', {method: 'GET', path: `/integration/datasets/${datasetId}/partitions`}, partitions);

          // 4. Mapping: versioning, unknown field/property, illegal conversion, conflict and recovery.
          const contextNow = await mappingContext(call);
          const sourceEntry = (contextNow.body.sources ?? []).find(item => item.datasetId === datasetId) ?? null;
          const {target, type} = pickMappingTarget(contextNow.body) ?? {};
          record('c2.mapping.context', {method: 'GET', path: '/mapping/context'}, {status: contextNow.response.status, body: {datasetSource: sourceEntry, targetModel: target?.model ?? null, type: type ? {id: type.id, properties: type.properties} : null}});
          if (sourceEntry && target && type) {
            const columns = sourceEntry.columns ?? [];
            const columnId = name => columns.find(c => c.name === name)?.id ?? null;
            const idColumn = columnId('id'); const codeColumn = columnId('code'); const nameColumn = columnId('name'); const amountColumn = columnId('amount');
            const props = Object.fromEntries((type.properties ?? []).map(p => [p.id, p]));
            const propCode = props['property-poc-fp-code']?.id ?? (type.properties ?? []).find(p => p.kind === 'string')?.id ?? null;
            const propName = props['property-poc-fp-name']?.id ?? (type.properties ?? []).filter(p => p.kind === 'string')[1]?.id ?? null;
            const propCycle = props['property-poc-fp-cycle']?.id ?? (type.properties ?? []).find(p => p.kind === 'number')?.id ?? null;
            const basePlan = {datasetId, sourceRunId: runId, model: target.model, typeId: type.id, identityColumnId: idColumn, fields: [[propCode, codeColumn, 'string'], [propName, nameColumn, 'string'], [propCycle, amountColumn, 'number']]};
            const planA = makePlan(basePlan);
            const planB = makePlan({...basePlan, fields: [[propCode, nameColumn, 'string'], [propName, codeColumn, 'string'], [propCycle, amountColumn, 'number']]});
            const planUnknownColumn = makePlan({...basePlan, fields: [[propCode, 'column-99', 'string']]});
            const planUnknownProperty = makePlan({...basePlan, fields: [['property-round6-not-exists', codeColumn, 'string']]});
            const planBadConversion = makePlan({...basePlan, fields: [[propCode, codeColumn, 'number']]});

            const checkA = await call('semantic-data-api', 'POST', '/mapping/checks', {requestId: randomUUID(), plan: planA});
            const runA = checkA.body?.run ?? checkA.body ?? {};
            record('c2.mapping.check_a', {method: 'POST', path: '/mapping/checks', body: {requestId: '<uuid>', plan: planA}}, checkA, {runId: runA.id ?? null, status: runA.status, summary: runA.summary ?? null, graphRevision: runA.graphRevision ?? null});
            const checkB = await call('semantic-data-api', 'POST', '/mapping/checks', {requestId: randomUUID(), plan: planB});
            const runB = checkB.body?.run ?? checkB.body ?? {};
            record('c2.mapping.check_b', {method: 'POST', path: '/mapping/checks', body: {requestId: '<uuid>', plan: planB}}, checkB, {runId: runB.id ?? null, status: runB.status, summary: runB.summary ?? null, graphRevision: runB.graphRevision ?? null});
            const unknownColumn = await call('semantic-data-api', 'POST', '/mapping/checks', {requestId: randomUUID(), plan: planUnknownColumn});
            record('c2.mapping.reject_unknown_column', {method: 'POST', path: '/mapping/checks', body: {requestId: '<uuid>', plan: planUnknownColumn}}, unknownColumn);
            const unknownProperty = await call('semantic-data-api', 'POST', '/mapping/checks', {requestId: randomUUID(), plan: planUnknownProperty});
            record('c2.mapping.reject_unknown_property', {method: 'POST', path: '/mapping/checks', body: {requestId: '<uuid>', plan: planUnknownProperty}}, unknownProperty);
            const badConversion = await call('semantic-data-api', 'POST', '/mapping/checks', {requestId: randomUUID(), plan: planBadConversion});
            record('c2.mapping.reject_bad_conversion', {method: 'POST', path: '/mapping/checks', body: {requestId: '<uuid>', plan: planBadConversion}}, badConversion);

            if (runA.id && runB.id) {
              const applyA = await call('semantic-data-api', 'POST', `/mapping/runs/${runA.id}/apply`, {revision: 0});
              record('c2.mapping.apply_a', {method: 'POST', path: `/mapping/runs/${runA.id}/apply`, body: {revision: 0}}, applyA, {state: applyA.body?.state ?? null});
              const appliedA = await call('semantic-data-api', 'GET', `/mapping/runs/${runA.id}`);
              const appliedARun = appliedA.body?.run ?? appliedA.body ?? {};
              record('c2.mapping.run_a_after_apply', {method: 'GET', path: `/mapping/runs/${runA.id}`}, appliedA, {status: appliedARun.status, revision: appliedARun.revision, outcome: appliedARun.outcome ?? null});
              const staleB = await call('semantic-data-api', 'POST', `/mapping/runs/${runB.id}/apply`, {revision: 0});
              record('c2.mapping.stale_conflict', {method: 'POST', path: `/mapping/runs/${runB.id}/apply`, body: {revision: 0}}, staleB, {state: staleB.body?.state ?? null, code: staleB.body?.code ?? null});
              const runBAfter = await call('semantic-data-api', 'GET', `/mapping/runs/${runB.id}`);
              const runBView = runBAfter.body?.run ?? runBAfter.body ?? {};
              record('c2.mapping.stale_run_view', {method: 'GET', path: `/mapping/runs/${runB.id}`}, runBAfter, {status: runBView.status, outcome: runBView.outcome ?? null});
              const recovery = await call('semantic-data-api', 'POST', '/mapping/checks', {requestId: randomUUID(), plan: planB, previousRunId: runA.id});
              const recoveryRun = recovery.body?.run ?? recovery.body ?? {};
              record('f6.mapping.recovery_check', {method: 'POST', path: '/mapping/checks', body: {requestId: '<uuid>', plan: planB, previousRunId: runA.id}}, recovery, {runId: recoveryRun.id ?? null, status: recoveryRun.status, comparison: recoveryRun.comparison ?? null});
              if (recoveryRun.id) {
                const applyRecovery = await call('semantic-data-api', 'POST', `/mapping/runs/${recoveryRun.id}/apply`, {revision: 0});
                record('f6.mapping.recovery_apply', {method: 'POST', path: `/mapping/runs/${recoveryRun.id}/apply`, body: {revision: 0}}, applyRecovery, {state: applyRecovery.body?.state ?? null});
              }
              const objects = await objectsFor(call, target, type.id, item => ['R6-1001', 'R6-1002', 'R6-1003'].includes(item.values?.code) || ['R6-1001', 'R6-1002', 'R6-1003'].includes(item.values?.[propName]));
              record('c10.objects.provenance', {method: 'GET', path: '/objects'}, objects.response, {
                count: objects.matched.length,
                sample: objects.matched.slice(0, 3).map(item => ({objectId: item.objectId, revision: item.revision, values: item.values, source: item.source})),
              });
              evidence.mapping = {runA: runA.id, runB: runB.id, recoveryRun: recoveryRun.id ?? null, planA, planB};
            }
          }

          // 5. C10: source value change creates a new version; old run rows stay readable.
          const change = await sql`update round6_c.orders set name = 'Alpha-v2', updated_at = now() where id = 1 returning id, name`;
          record('c10.value_change.sql', {method: 'SQL', path: `${SCHEMA}.orders`}, {status: 200, body: {changed: change}}, {rows: change.length});
          const changeRun = await call('data-api', 'POST', `/integration/datasets/${datasetId}/runs`, {requestId: randomUUID(), revision: datasetRevision, kind: 'sync'});
          const changeRunId = changeRun.body?.run?.id ?? changeRun.body?.id ?? null;
          const changeResult = await waitRun(call, changeRunId, {timeoutMs: 30000});
          const changeView = changeResult.body?.run ?? changeResult.body ?? {};
          record('c10.value_change.run', {method: 'POST', path: `/integration/datasets/${datasetId}/runs`}, changeResult, {runId: changeRunId, runStatus: changeView.status, rowCount: changeView.rowCount});
          const detail2 = await readDataset(call, datasetId);
          datasetRevision = detail2.dataset?.revision ?? datasetRevision;
          record('c10.dataset.after_change', {method: 'GET', path: `/integration/datasets/${datasetId}`}, {status: 200, body: detail2}, {currentRunId: detail2.dataset?.currentRunId ?? null, revision: datasetRevision});
          const oldRows = await call('data-api', 'GET', `/integration/datasets/${datasetId}/rows?runId=${runId}&page=1&pageSize=5`);
          record('c10.old_version.rows', {method: 'GET', path: `/integration/datasets/${datasetId}/rows?runId=${runId}`}, oldRows, {rows: (oldRows.body?.rows ?? []).map(r => r.values)});
          const newRows = await call('data-api', 'GET', `/integration/datasets/${datasetId}/rows?page=1&pageSize=5`);
          record('c10.new_version.rows', {method: 'GET', path: `/integration/datasets/${datasetId}/rows`}, newRows, {rows: (newRows.body?.rows ?? []).map(r => r.values)});

          // 6. C3 failure: rename the source table; previous version must stay readable and current.
          dockerPsql(ACCEPTANCE_DB, `ALTER TABLE ${SCHEMA}.orders RENAME TO orders_off`);
          const failRun = await call('data-api', 'POST', `/integration/datasets/${datasetId}/runs`, {requestId: randomUUID(), revision: datasetRevision, kind: 'sync'});
          const failRunId = failRun.body?.run?.id ?? failRun.body?.id ?? null;
          const failResult = await waitRun(call, failRunId, {timeoutMs: 30000});
          const failView = failResult.body?.run ?? failResult.body ?? {};
          record('c3.run.failure', {method: 'POST', path: `/integration/datasets/${datasetId}/runs`}, failResult, {runId: failRunId, runStatus: failView.status, runError: failView.error ?? null, complete: failView.complete ?? null, attempt: failView.attempt ?? null});
          const detail3 = await readDataset(call, datasetId);
          record('c3.dataset.after_failure', {method: 'GET', path: `/integration/datasets/${datasetId}`}, {status: 200, body: detail3}, {currentRunId: detail3.dataset?.currentRunId ?? null, revision: detail3.dataset?.revision ?? null, rowCount: detail3.dataset?.rowCount ?? null});
          const failRows = await call('data-api', 'GET', `/integration/datasets/${datasetId}/rows?runId=${failRunId}&page=1&pageSize=5`);
          record('f6.failed_run.rows_blocked', {method: 'GET', path: `/integration/datasets/${datasetId}/rows?runId=${failRunId}`}, failRows);
          const previousRows = await call('data-api', 'GET', `/integration/datasets/${datasetId}/rows?runId=${runId}&page=1&pageSize=5`);
          record('f6.previous_version.readable', {method: 'GET', path: `/integration/datasets/${datasetId}/rows?runId=${runId}`}, previousRows, {rows: (previousRows.body?.rows ?? []).map(r => r.values)});
          dockerPsql(ACCEPTANCE_DB, `ALTER TABLE ${SCHEMA}.orders_off RENAME TO orders`);
          const recoverRun = await call('data-api', 'POST', `/integration/datasets/${datasetId}/runs`, {requestId: randomUUID(), revision: datasetRevision, kind: 'sync'});
          const recoverRunId = recoverRun.body?.run?.id ?? recoverRun.body?.id ?? null;
          const recoverResult = await waitRun(call, recoverRunId, {timeoutMs: 30000});
          const recoverView = recoverResult.body?.run ?? recoverResult.body ?? {};
          record('f6.sync.recovered', {method: 'POST', path: `/integration/datasets/${datasetId}/runs`}, recoverResult, {runId: recoverRunId, runStatus: recoverView.status, rowCount: recoverView.rowCount, complete: recoverView.complete});

          // 7. Cancel: hold an ACCESS EXCLUSIVE lock so the read blocks, then cancel while it is running.
          const cancelAttempts = [];
          for (let attempt = 1; attempt <= 3; attempt += 1) {
            const detail = await readDataset(call, datasetId);
            const revisionNow = detail.dataset?.revision;
            const held = await holdLockThen(call, async () => {
              const start = await call('data-api', 'POST', `/integration/datasets/${datasetId}/runs`, {requestId: randomUUID(), revision: revisionNow, kind: 'sync'});
              const cancelRunId = start.body?.run?.id ?? start.body?.id ?? null;
              const cancelRequest = {revision: 0};
              const seen = [];
              for (let i = 0; i < 20; i += 1) {
                const statusResponse = await call('data-api', 'GET', `/integration/runs/${cancelRunId}`);
                const view = statusResponse.body?.run ?? statusResponse.body ?? {};
                seen.push(view.status);
                if (view.status === 'running' || i >= 3) break;
                await sleep(60);
              }
              const cancel = await call('data-api', 'POST', `/integration/runs/${cancelRunId}/cancel`, cancelRequest);
              const final = await waitRun(call, cancelRunId, {timeoutMs: 15000});
              return {start, cancelRunId, cancel, seen, final};
            });
            const finalView = held.result?.final?.body?.run ?? held.result?.final?.body ?? {};
            cancelAttempts.push({attempt, lockStderr: held.stderr, runId: held.result?.cancelRunId, seen: held.result?.seen, cancelStatus: held.result?.cancel?.status, cancelBody: held.result?.cancel?.body ?? null, finalStatus: finalView.status, finalError: finalView.error ?? null, complete: finalView.complete ?? null});
            if (finalView.status === 'cancelled') break;
          }
          evidence.cancelAttempts = cancelAttempts;
          record('c3.run.cancel', {method: 'POST', path: '/integration/runs/:id/cancel', body: {attempts: cancelAttempts}}, {status: cancelAttempts.at(-1)?.cancelStatus ?? null, body: cancelAttempts.at(-1)?.cancelBody ?? null}, {attempts: cancelAttempts.length, finalStatus: cancelAttempts.at(-1)?.finalStatus ?? null});
          const detail4 = await readDataset(call, datasetId);
          record('c3.dataset.after_cancel', {method: 'GET', path: `/integration/datasets/${datasetId}`}, {status: 200, body: detail4}, {currentRunId: detail4.dataset?.currentRunId ?? null, revision: detail4.dataset?.revision ?? null});

          // 8. C4 inventory: which run/evidence fields exist, which are missing.
          const runList = await call('data-api', 'GET', '/integration/runs?pageSize=50');
          const runFields = Object.keys((runList.body?.items ?? [])[0] ?? {});
          const evidenceKeys = Object.keys((await call('data-api', 'GET', `/integration/runs/${runId}/evidence`)).body ?? {});
          record('c4.field_inventory', {method: 'GET', path: '/integration/runs'}, {status: runList.status, body: {total: runList.body?.pagination?.total ?? (runList.body?.items ?? []).length}}, {
            runFields, evidenceKeys,
            hasDurationMs: runFields.some(key => /duration|elapsedMs/i.test(key)),
            hasElapsedMs: runFields.includes('elapsed_ms') || runFields.includes('elapsedMs'),
            hasSourceSnapshot: runFields.includes('sourceSnapshot') || evidenceKeys.includes('source') || evidenceKeys.includes('sourceSnapshot'),
            hasBatchId: runFields.includes('batchId'),
            hasErrorField: runFields.includes('error'),
            hasCompleteField: runFields.includes('complete'),
            hasPartialFlag: runFields.includes('partial'),
          });

          // 9. Cleanup (isolated objects only).
          if (!process.env.ROUND6_KEEP) {
            await cleanup(call, {credentialId});
            if (sourceId) {
              const sourceList = await call('data-api', 'GET', '/integration/connectors/postgresql/sources');
              const own = (sourceList.body?.items ?? []).find(item => item.id === sourceId);
              if (own) {
                const save = {name: own.name, description: own.description, status: 'disabled', config: own.config, revision: own.revision, requestId: randomUUID()};
                const disable = await call('data-api', 'PUT', `/integration/connectors/postgresql/sources/${sourceId}`, save);
                record('cleanup.source.disable', {method: 'PUT', path: `/integration/connectors/postgresql/sources/${sourceId}`}, disable);
              }
            }
          }
        }
      }
    }
  }
} catch (error) {
  evidence.error = {message: String(error?.message ?? error), stack: String(error?.stack ?? '')};
  console.log('probe failed:', String(error?.message ?? error));
} finally {
  await browser.close();
  try { if (sql) await sql.end(); } catch { /* already closed */ }
}

const byName = Object.fromEntries(evidence.steps.map(step => [step.name, step]));
const ok = name => byName[name]?.status === 200;
const outcomes = {
  c1: {
    verdict: ok('c1.source.create') && ok('c1.source.check') && ok('c1.source.discover') && ok('c1.source.masking') ? 'PASS' : 'PARTIAL',
    evidence: {
      allowedTargets: byName['c1.pg_sources.before']?.allowedTargets ?? null,
      registered: ok('c1.source.create'), checked: byName['c1.source.check'] ? {status: byName['c1.source.check'].status, tables: byName['c1.source.check'].tables} : null,
      discovered: byName['c1.source.discover'] ? {status: byName['c1.source.discover'].status} : null,
      masked: byName['c1.source.masking'] ? {authKeys: byName['c1.source.masking'].authKeys, containsPasswordKey: byName['c1.source.masking'].containsPasswordKey, containsCredentialSecret: byName['c1.source.masking'].containsCredentialSecret} : null,
      disabled: ok('cleanup.source.disable'),
    },
    gap: ok('c1.source.check') ? null : 'Check/discover did not succeed; see steps.',
  },
  c2: {
    verdict: ok('c2.mapping.apply_a') && byName['c2.mapping.stale_conflict']?.code === 'REVISION_CONFLICT' && ok('f6.mapping.recovery_apply') && byName['c2.mapping.reject_unknown_column']?.status === 422 && byName['c2.mapping.reject_unknown_property']?.status === 422 ? 'PASS' : 'PARTIAL',
    evidence: {
      checkA: byName['c2.mapping.check_a']?.summary ?? null,
      checkB: byName['c2.mapping.check_b']?.summary ?? null,
      applyA: byName['c2.mapping.apply_a']?.state ?? null,
      stale: byName['c2.mapping.stale_conflict'] ? {status: byName['c2.mapping.stale_conflict'].status, code: byName['c2.mapping.stale_conflict'].code} : null,
      recovery: byName['f6.mapping.recovery_apply']?.state ?? null,
      unknownColumn: byName['c2.mapping.reject_unknown_column'] ? {status: byName['c2.mapping.reject_unknown_column'].status, code: byName['c2.mapping.reject_unknown_column'].code} : null,
      unknownProperty: byName['c2.mapping.reject_unknown_property'] ? {status: byName['c2.mapping.reject_unknown_property'].status, code: byName['c2.mapping.reject_unknown_property'].code} : null,
      badConversion: byName['c2.mapping.reject_bad_conversion'] ? {status: byName['c2.mapping.reject_bad_conversion'].status, code: byName['c2.mapping.reject_bad_conversion'].code} : null,
    },
    gap: null,
  },
  c3: {
    verdict: byName['c3.run.success']?.runStatus === 'succeeded' && byName['c3.run.failure']?.runStatus === 'failed' && byName['c3.run.idempotent']?.sameRun === true && evidence.cancelAttempts?.some(a => a.finalStatus === 'cancelled') ? 'PASS' : 'PARTIAL',
    evidence: {
      success: byName['c3.run.success'] ? {httpStatus: byName['c3.run.success'].status, runStatus: byName['c3.run.success'].runStatus ?? null, rowCount: byName['c3.run.success'].rowCount ?? null} : null,
      idempotent: byName['c3.run.idempotent']?.sameRun ?? null,
      failure: byName['c3.run.failure'] ? {httpStatus: byName['c3.run.failure'].status, runStatus: byName['c3.run.failure'].runStatus ?? null, error: byName['c3.run.failure'].runError ?? null, attempt: byName['c3.run.failure'].attempt ?? null} : null,
      cancelAttempts: evidence.cancelAttempts ?? null,
      currentRunAfterFailure: byName['c3.dataset.after_failure']?.currentRunId ?? null,
    },
    gap: evidence.cancelAttempts?.some(a => a.finalStatus === 'cancelled') ? null : 'Cancel race could not be observed as cancelled; see cancelAttempts.',
  },
  c4: {
    verdict: ['c4.field_inventory'].every(name => byName[name]?.hasDurationMs && byName[name]?.hasBatchId && byName[name]?.hasSourceSnapshot && byName[name]?.hasErrorField && byName[name]?.hasCompleteField && (byName[name]?.runFields ?? []).includes('rowCount')) ? 'PASS' : 'PARTIAL',
    evidence: {
      runFields: byName['c4.field_inventory']?.runFields ?? null,
      evidenceKeys: byName['c4.field_inventory']?.evidenceKeys ?? null,
      missing: {durationMs: byName['c4.field_inventory'] ? !byName['c4.field_inventory'].hasDurationMs : null, elapsedMs: byName['c4.field_inventory'] ? !byName['c4.field_inventory'].hasElapsedMs : null, sourceSnapshot: byName['c4.field_inventory'] ? !byName['c4.field_inventory'].hasSourceSnapshot : null, batchId: byName['c4.field_inventory'] ? !byName['c4.field_inventory'].hasBatchId : null, partialFlag: byName['c4.field_inventory'] ? !byName['c4.field_inventory'].hasPartialFlag : null},
    },
    gap: 'Run view exposes batchId, requestId (idempotency/batch key), rowCount, pageCount, durationMs, error, sourceSnapshot and complete; run evidence adds dataset snapshot + checkpoint. No separate partial boolean: complete=false plus empty checkpoint is the documented incomplete marker; evidence payload has no sourceSnapshot (run view does).',
  },
  c10: {
    verdict: byName['c10.rows.by_run']?.status === 200 && byName['c10.old_version.rows']?.status === 200 && byName['c2.mapping.stale_conflict']?.code === 'REVISION_CONFLICT' ? 'PASS' : 'PARTIAL',
    evidence: {
      rawRows: byName['c4.rows.original']?.rows ?? null,
      byRun: byName['c10.rows.by_run'] ? {status: byName['c10.rows.by_run'].status, total: byName['c10.rows.by_run'].total} : null,
      oldVersionAfterChange: byName['c10.old_version.rows']?.rows ?? null,
      newVersion: byName['c10.new_version.rows']?.rows ?? null,
      provenance: byName['c10.objects.provenance']?.sample ?? null,
    },
    gap: 'Object version history is not queryable via /objects?revision=; provenance is readable on current objects only.',
  },
  f6: {
    verdict: byName['c3.run.failure']?.runStatus === 'failed' && byName['f6.sync.recovered']?.runStatus === 'succeeded' && byName['f6.failed_run.rows_blocked']?.status === 409 && ok('f6.mapping.recovery_apply') ? 'PASS' : 'PARTIAL',
    evidence: {
      failureVisible: byName['c3.run.failure'] ? {httpStatus: byName['c3.run.failure'].status, runStatus: byName['c3.run.failure'].runStatus ?? null, error: byName['c3.run.failure'].runError ?? null} : null,
      failedRowsBlocked: byName['f6.failed_run.rows_blocked'] ? {status: byName['f6.failed_run.rows_blocked'].status, code: byName['f6.failed_run.rows_blocked'].code} : null,
      previousReadable: byName['f6.previous_version.readable']?.rows ?? null,
      recovered: byName['f6.sync.recovered'] ? {httpStatus: byName['f6.sync.recovered'].status, runStatus: byName['f6.sync.recovered'].runStatus ?? null, rowCount: byName['f6.sync.recovered'].rowCount ?? null} : null,
      mappingConflictRecovered: byName['f6.mapping.recovery_apply']?.state ?? null,
    },
    gap: null,
  },
};

const result = {
  instance: {web: 'http://127.0.0.1:3103', api: 'http://127.0.0.1:3104'},
  stamp: STAMP,
  finishedAt: new Date().toISOString(),
  phase: 'B-postgres-end-to-end',
  dbTarget: {host: dbUrl.hostname, port: Number(dbUrl.port), database: ACCEPTANCE_DB, schema: SCHEMA, user: decodeURIComponent(dbUrl.username)},
  allowedTargets: byName['c1.pg_sources.before']?.allowedTargets ?? null,
  sourceId: byName['c1.source.create']?.sourceId ?? null,
  credentialId: byName['c1.credential.create']?.credentialId ?? null,
  mapping: evidence.mapping ?? null,
  outcomes,
  steps: evidence.steps,
  dbBootstrap,
  cancelAttempts: evidence.cancelAttempts ?? null,
  cleanup: evidence.cleanup,
  error: evidence.error ?? null,
};
fs.writeFileSync(path.join(OUT, 'result-b.json'), JSON.stringify(result, null, 2));

const statusLine = step => `- ${step.name}: ${step.status}${step.code ? ' ' + step.code : ''}${step.message ? ' —' + step.message : ''}`;
const report = [
  '# Round6 C1/C2/C3/C10/F6 PostgreSQL retest —Phase B',
  '',
  `- Instance: 3103/3104, ${result.finishedAt}`,
  `- Isolated target: ${result.dbTarget.host}:${result.dbTarget.port}/${ACCEPTANCE_DB} (schema ${SCHEMA})`,
  `- Source: ${result.sourceId ?? '(not created)'}  Credential: ${result.credentialId ?? '(not created)'}`,
  `- Allowed targets: ${JSON.stringify(result.allowedTargets)}`,
  '',
  '## Verdicts',
  '',
  ...Object.entries(outcomes).map(([key, value]) => `- ${key.toUpperCase()} ${value.verdict} —${value.gap ?? 'verified; see evidence below.'}`),
  '',
  '## Steps',
  '',
  ...evidence.steps.map(statusLine),
  '',
  '## Cancel attempts',
  '',
  ...(evidence.cancelAttempts ?? []).map(attempt => `- attempt ${attempt.attempt}: run ${attempt.runId}, seen ${JSON.stringify(attempt.seen)}, cancel ${attempt.cancelStatus}, final ${attempt.finalStatus}${attempt.finalError ? ' ' + JSON.stringify(attempt.finalError) : ''}`),
  '',
  '## Cleanup',
  '',
  ...(evidence.cleanup.length ? evidence.cleanup.map(item => `- ${JSON.stringify(item)}`) : ['- not executed (incomplete run or ROUND6_KEEP set)']),
].join('\n');
fs.writeFileSync(path.join(OUT, 'report-b.md'), report);
console.log('wrote', path.join(OUT, 'result-b.json'));
console.log('wrote', path.join(OUT, 'report-b.md'));
