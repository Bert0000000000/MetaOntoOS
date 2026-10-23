import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import assert from 'node:assert/strict';
import { expectedDescendants } from './fixture.mjs';
import { execFile as execFileCallback } from 'node:child_process';
import { promisify } from 'node:util';
const execFile = promisify(execFileCallback);

export function decodeResponse(raw, path) {
  if (!raw) return null;
  if (path.endsWith('/schema') && raw.trimStart().startsWith('define')) return raw;
  return JSON.parse(raw);
}

export function validateOptions({ origin, runId }) {
  const url = new URL(origin);
  if (url.protocol !== 'http:' || !['127.0.0.1', 'localhost'].includes(url.hostname) || !['56641'].includes(url.port) || url.username || url.password || url.pathname !== '/' || url.search || url.hash) throw new Error('TypeDB probe requires its dedicated loopback HTTP port');
  if (!/^[a-z0-9_]{1,48}$/.test(runId)) throw new Error('Unsafe runId');
  return { origin: url.origin, database: `g0_${runId}` };
}

export function assertResponse(status, body) {
  if (status < 200 || status >= 300 || body?.error || body?.errors?.length || (body?.code && body?.message)) throw new TypeDBResponseError(status, body?.error ?? body?.errors ?? body);
  if (body?.warning) throw new Error(`incomplete TypeDB result: ${body.warning}`);
  return body;
}

class TypeDBResponseError extends Error {
  constructor(status, body) { super(JSON.stringify({ status, error: body })); this.status = status; this.code = body?.code; }
}

export async function expectNativeRejection(action, expectedCodes, readback) {
  let rejected;
  try { await action(); }
  catch (error) {
    if (!(error instanceof TypeDBResponseError) || error.status !== 400 || !expectedCodes.includes(error.code)) throw new Error(`Unexpected rejection; expected native ${expectedCodes.join('/')}: ${error.message}`, { cause: error });
    rejected = error;
  }
  if (!rejected) throw new Error(`Expected native rejection ${expectedCodes.join('/')} but operation succeeded`);
  const state = await readback();
  return { rejected: true, code: rejected.code, error: rejected.message, readback: state };
}

export const normalizeSchema = text => text.replace(/\s+/g, ' ').trim();
export const recoveryQueries = [
  ...['product', 'material', 'supplier'].map(kind => `match $x isa ${kind}, has identity $k, has workspace $w, has model-version $m, has amount $n, has display-name $d, has visibility $v; sort $k asc; fetch { "kind": "${kind}", "key": $k, "workspace": $w, "version": $m, "value": $n, "name": $d, "visibility": $v };`),
  'match $r isa composition, links (parent: $p, child: $c), has identity $k, has workspace $w, has model-version $v, has amount $n, has authority $a; $p has identity $f; $c has identity $t; sort $k asc; fetch { "key": $k, "workspace": $w, "version": $v, "from": $f, "to": $t, "quantity": $n, "authority": $a };',
  'match $r isa supply, links (supplier: $s, material: $m, product: $p), has identity $k, has workspace $w, has model-version $v; $s has identity $sk; $m has identity $mk; $p has identity $pk; sort $k asc; fetch { "key": $k, "workspace": $w, "version": $v, "supplier": $sk, "material": $mk, "product": $pk };',
  'match $m isa model, has identity $k, has workspace $w, has model-version $v, has state $s; sort $k asc; fetch { "key": $k, "workspace": $w, "version": $v, "state": $s };',
  'match $o isa operation, has identity $k, has amount $n; sort $k asc; fetch { "key": $k, "amount": $n };'
];

const q = value => JSON.stringify(value);
const schema = `define
attribute identity value string;
attribute workspace value string;
attribute model-version value integer;
attribute display-name value string;
attribute visibility value string;
attribute amount value integer;
attribute authority value string;
attribute state value string;
entity object @abstract, owns identity @key, owns workspace @card(1), owns model-version @card(1), owns display-name @card(1), owns visibility @card(1), owns amount @card(1);
entity product sub object, plays composition:parent, plays composition:child, plays supply:product;
entity material sub object, plays composition:child, plays composition:parent, plays supply:material;
entity supplier sub object, plays supply:supplier;
relation composition, relates parent @card(1), relates child @card(1), owns identity @key, owns workspace @card(1), owns model-version @card(1), owns amount @card(1), owns authority @card(1);
relation supply, relates supplier @card(1), relates material @card(1), relates product @card(1), owns identity @key, owns workspace @card(1), owns model-version @card(1);
entity model, owns identity @key, owns workspace @card(1), owns model-version @card(1), owns state @card(1);
entity operation, owns identity @key, owns amount @card(1);`;

export async function probe({ origin = 'http://127.0.0.1:56641', username = 'admin', password = 'password', runId, outputDir = '.local/g0', fixture }) {
  const safe = validateOptions({ origin, runId });
  const started = new Date().toISOString();
  const checks = Array.from({ length: 12 }, (_, i) => ({ id: `V${i + 1}`, status: 'not-run', layer: 'native', summary: 'Not executed', evidence: [] }));
  const metrics = { queryLatenciesMs: [], entityCount: fixture.entities.length, relationCount: fixture.relations.length, supplyCount: fixture.supplies.length };
  const resources = { database: safe.database, container: 'metaontoos-g0-typedb-20261023', volume: 'metaontoos-g0-typedb-20261023-data', origin: safe.origin, image: 'typedb/typedb:3.14.1' };
  let token;
  const request = async (path, body, method = 'POST') => {
    const response = await fetch(`${safe.origin}${path}`, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(45000) });
    const raw = await response.text();
    return assertResponse(response.status, decodeResponse(raw, path));
  };
  const open = async (type, database = safe.database, options = {}) => {
    const result = await request('/v1/transactions/open', { databaseName: database, transactionType: type, transactionOptions: { transactionTimeoutMillis: 60000, schemaLockAcquireTimeoutMillis: 1000, ...options } });
    return result.transactionId;
  };
  const close = id => request(`/v1/transactions/${id}/close`);
  const query = async (id, text) => {
    const t = performance.now();
    try { return await request(`/v1/transactions/${id}/query`, { query: text, queryOptions: { includeQueryStructure: false, answerCountLimit: 100000 } }); }
    finally { metrics.queryLatenciesMs.push(performance.now() - t); }
  };
  const transaction = async (type, fn, database) => {
    const id = await open(type, database);
    let phase = 'query', failure;
    try { const value = await fn(id); phase = 'commit'; if (type !== 'read') await request(`/v1/transactions/${id}/commit`); return value; }
    catch (error) { failure = error; error.phase ??= phase; throw error; }
    finally { try { await close(id); } catch (error) { throw new Error(`Transaction cleanup failed [phase=close, priorPhase=${failure?.phase ?? 'none'}, priorError=${failure?.message ?? 'none'}]: ${error.message}`, { cause: error }); } }
  };
  const read = text => transaction('read', id => query(id, text));
  const write = text => transaction('write', id => query(id, text));
  const boundedPaths = async (start, { workspace, version, maxDepth = 3, publicOnly = false }) => {
    const found = new Set();
    for (let depth = 1; depth <= maxDepth; depth++) {
      const nodes = Array.from({ length: depth + 1 }, (_, i) => `$n${i} isa object, has workspace ${q(workspace)}, has model-version ${version}${publicOnly ? ', has visibility "public"' : ''};`).join(' ');
      const edges = Array.from({ length: depth }, (_, i) => `$r${i} isa composition, links (parent: $n${i}, child: $n${i+1}), has workspace ${q(workspace)}, has model-version ${version};`).join(' ');
      const result = await read(`match ${nodes} $n0 has identity ${q(start)}; ${edges} $n${depth} has identity $k; fetch { "key": $k };`);
      for (const row of result.answers) if (row.key !== start) found.add(row.key);
    }
    return [...found].sort();
  };
  const rows = response => response.answers ?? [];
  const count = async text => rows(await read(`${text} reduce $n = count;`))[0]?.data?.n?.value;
  const absentIdentity = async identity => { const actual = await count(`match $x has identity ${q(identity)};`); assert.equal(actual, 0); return { identity, actual, expected: 0 }; };
  const expectRejected = (text, codes, readback) => expectNativeRejection(() => write(text), codes, readback);
  const check = async (number, layer, fn) => {
    const result = checks[number - 1]; result.layer = layer;
    try { Object.assign(result, await fn()); }
    catch (error) { Object.assign(result, { status: 'fail', summary: error.message, evidence: [{ error: error.message }] }); }
  };
  const entityInsert = (entity, variable = '$e') => `${variable} isa ${entity.kind}, has identity ${q(entity.key)}, has workspace ${q(entity.workspace)}, has model-version ${entity.version}, has display-name ${q(entity.name)}, has visibility ${q(entity.visibility)}, has amount ${Math.trunc(entity.value ?? 0)};`;
  const findKey = (reference, scope) => fixture.entities.find(e => e.key === reference || (e.id === reference && e.workspace === scope.workspace && e.version === scope.version))?.key ?? reference;
  const kindOf = reference => fixture.entities.find(e => e.key === reference)?.kind ?? "object";
  const relationInsert = (relation, i) => `match $p isa ${kindOf(findKey(relation.from, relation))}, has identity ${q(findKey(relation.from, relation))}; $c isa ${kindOf(findKey(relation.to, relation))}, has identity ${q(findKey(relation.to, relation))}; insert $r isa composition, links (parent: $p, child: $c), has identity ${q(`${relation.workspace}:${relation.version}:composition:${relation.id}`)}, has workspace ${q(relation.workspace)}, has model-version ${relation.version}, has amount ${Math.trunc(relation.quantity)}, has authority ${q(relation.authority)};`;
  let version;
  try {
    version = await request('/v1/version', undefined, 'GET');
    token = (await request('/v1/signin', { username, password })).token;
    if (!token) throw new Error('TypeDB signin returned no token');
    // Never replace a pre-existing database: every run owns a unique namespace.
    const databases = await request('/v1/databases', undefined, 'GET');
    if (databases.databases.some(d => d.name === safe.database)) throw new Error('Probe database already exists; choose a fresh runId');
    await request(`/v1/databases/${safe.database}`);
    await transaction('schema', id => query(id, schema));
    const loadStart = performance.now();
    await transaction('write', async id => {
      await query(id, `insert ${fixture.entities.map((e, i) => entityInsert(e, `$e${i}`)).join('\n')}`);
      for (const [i, relation] of fixture.relations.entries()) await query(id, relationInsert(relation, i));
      for (const supply of fixture.supplies) await query(id, `match $s isa supplier, has identity ${q(findKey(supply.supplier, supply))}; $m isa material, has identity ${q(findKey(supply.material, supply))}; $p isa product, has identity ${q(findKey(supply.product, supply))}; insert $r isa supply, links (supplier: $s, material: $m, product: $p), has identity ${q(`${supply.workspace}:${supply.version}:supply:${supply.id}`)}, has workspace ${q(supply.workspace)}, has model-version ${supply.version};`);
      for (const model of fixture.models) await query(id, `insert $m isa model, has identity ${q(`${model.workspace}:${model.version}`)}, has workspace ${q(model.workspace)}, has model-version ${model.version}, has state ${q(model.state)};`);
    });
    metrics.loadMs = performance.now() - loadStart;
    await check(1, 'native', async () => {
      const supplier = fixture.entities.find(e => e.kind === 'supplier');
      const target = fixture.entities.find(e => e.kind === 'material' && e.workspace === supplier.workspace && e.version === supplier.version);
      const illegalRole = await expectRejected(`match $s isa supplier, has identity ${q(supplier.key)}; $m isa material, has identity ${q(target.key)}; insert $r isa composition, links (parent: $s, child: $m), has identity "illegal-role", has workspace "g0_a", has model-version 1, has amount 1, has authority "platform";`, ["INF11"], () => absentIdentity("illegal-role"));
      assert.equal(illegalRole.rejected, true);
      const actualSupplies = await count('match $s isa supply;');
      assert.equal(actualSupplies, fixture.supplies.length);
      return { status: 'pass', summary: 'Native role typing rejects supplier as composition parent; all ternary supply relations committed', evidence: [illegalRole, { actualSupplies }] };
    });
    await check(2, 'native', async () => {
      const first = fixture.entities[0];
      const duplicate = await expectRejected(`insert ${entityInsert(first)}`, ["CNT9"], async () => { const actual = await count(`match $e isa object, has identity ${q(first.key)};`); assert.equal(actual, 1); return { identity: first.key, actual, expected: 1 }; });
      const missing = await expectRejected('insert $e isa product, has identity "missing-cardinality";', ["CNT5"], () => absentIdentity("missing-cardinality"));
      assert.equal(duplicate.rejected, true); assert.equal(missing.rejected, true);
      const scopeProducts = fixture.entities.filter(e => e.workspace === 'g0_a' && e.version === 1 && e.kind === 'product');
      const scopeMaterial = fixture.entities.find(e => e.workspace === 'g0_a' && e.version === 1 && e.kind === 'material');
      const roleCardinality = await expectRejected(`match $p isa product, has identity ${q(scopeProducts[0].key)}; $q isa product, has identity ${q(scopeProducts[1].key)}; $c isa material, has identity ${q(scopeMaterial.key)}; insert $r isa composition, links (parent: $p, parent: $q, child: $c), has identity "too-many-parents", has workspace "g0_a", has model-version 1, has amount 1, has authority "platform";`, ["CNT5"], () => absentIdentity("too-many-parents"));
      assert.equal(roleCardinality.rejected, true);
      const ids = await Promise.all([open('write'), open('write')]);
      const outcomes = [];
      try {
        for (const id of ids) await query(id, 'insert $o isa operation, has identity "concurrent-key", has amount 1;');
        await request(`/v1/transactions/${ids[0]}/commit`); outcomes.push('committed');
        outcomes.push(await expectNativeRejection(() => request(`/v1/transactions/${ids[1]}/commit`), ['STC2', 'CNT9'], async () => {
          const actual = await count('match $o isa operation, has identity "concurrent-key";'); assert.equal(actual, 1); return { actual, expected: 1 };
        }));
      } finally { await Promise.all(ids.map(close)); }
      assert.equal(outcomes.filter(x => x === 'committed').length, 1);
      assert.equal(await count('match $o isa operation, has identity "concurrent-key";'), 1);
      return { status: 'pass', summary: 'Native @key, required ownership and maximum role cardinality, and concurrent uniqueness preserved', evidence: [duplicate, missing, roleCardinality, { concurrentOutcomes: outcomes }] };
    });
    await check(3, 'platform', async () => {
      const lifecycle = [];
      for (const state of ['draft-edited', 'published', 'withdrawn', 'draft']) {
        await write(`match $m isa model, has identity "g0_a:2"; update $m has state ${q(state)};`);
        const actual = rows(await read('match $m isa model, has identity "g0_a:2", has state $s; fetch { "state": $s };'))[0]?.state;
        assert.equal(actual, state); lifecycle.push(actual);
        assert.equal(await count('match $m isa model, has identity "g0_a:1", has state "published";'), 1);
      }
      return { status: 'partial', summary: 'Adapter metadata lifecycle edit/publish/withdraw persisted and read back without changing version 1; semantic draft validation and serving pointer not implemented', evidence: [{ lifecycle, version1Unchanged: true }] };
    });
    await check(4, 'mixed', async () => {
      const counts = [];
      for (const v of [1, 2]) {
        const actual = await count(`match $e isa object, has workspace "g0_a", has model-version ${v};`);
        const expected = fixture.entities.filter(e => e.workspace === 'g0_a' && e.version === v).length;
        assert.equal(actual, expected); counts.push({ version: v, actual, expected });
      }
      const incompatible = await expectNativeRejection(() => transaction('schema', tx => query(tx, 'redefine attribute amount value string;')), ['SVL50'], async () => {
        const actual = await count('match $e isa object, has workspace "g0_a", has model-version 1, has amount $v;'); assert.equal(actual, counts[0].expected); return { actual, expected: counts[0].expected };
      });
      assert.equal(incompatible.rejected, true);
      assert.equal(await count('match $e isa object, has workspace "g0_a", has model-version 1, has amount $v;'), counts[0].expected);
      return { status: 'partial', summary: 'Scoped versions coexist and incompatible global integer-to-string schema change rejected without losing old values; per-model schema evolution remains platform work', evidence: [...counts, incompatible] };
    });
    await check(5, 'native', async () => {
      const expected = fixture.entities.filter(e => e.workspace === 'g0_a' && e.version === 1).sort((a,b) => a.key.localeCompare(b.key)).slice(1, 6).map(e => ({ key: e.key, name: e.name, amount: Math.trunc(e.value ?? 0) }));
      const response = await read('match $e isa object, has workspace "g0_a", has model-version 1, has identity $k, has display-name $n, has amount $v; sort $k asc; offset 1; limit 5; fetch { "key": $k, "name": $n, "amount": $v };');
      assert.deepEqual(rows(response), expected);
      const actual = await count('match $e isa object, has workspace "g0_a", has model-version 1;');
      assert.equal(actual, fixture.entities.filter(e => e.workspace === 'g0_a' && e.version === 1).length);
      return { status: 'pass', summary: 'Native scoped object attributes, sort, page and count match independent fixture expectations', evidence: [{ expected, actual: rows(response), scopedCount: actual }] };
    });
    await check(6, 'mixed', async () => {
      const r = fixture.relations[0];
      const from = findKey(r.from, r), to = findKey(r.to, r);
      const forward = await read(`match $p has identity ${q(from)}; $r isa composition, links (parent: $p, child: $c), has workspace ${q(r.workspace)}, has model-version ${r.version}; $c has identity $k; fetch { "key": $k };`);
      const expected = fixture.relations.filter(x => x.workspace === r.workspace && x.version === r.version && findKey(x.from, x) === from).map(x => findKey(x.to,x)).sort();
      assert.deepEqual(rows(forward).map(x => x.key).sort(), expected);
      const reverse = await read(`match $c has identity ${q(to)}; $r isa composition, links (parent: $p, child: $c); $p has identity $k; fetch { "key": $k };`);
      assert(rows(reverse).some(x => x.key === from));
      const paths = [];
      for (const maxDepth of [1, 3]) for (const publicOnly of [false, true]) {
        const options = { workspace: r.workspace, version: r.version, maxDepth, publicOnly };
        const actual = await boundedPaths(from, options), expected = expectedDescendants(fixture, from, options);
        assert.deepEqual(actual, expected); paths.push({ ...options, actual, expected });
      }
      return { status: 'partial', summary: 'Native forward/reverse and bounded depth 1/3 multi-branch paths match oracle with visibility predicates; arbitrary path filters, truncation and general completeness contract remain untested', evidence: [{ forward: rows(forward), reverse: rows(reverse), paths, maxSupportedDepth: 3 }] };
    });
    await check(7, 'platform', async () => {
      const hidden = fixture.entities.filter(e => e.visibility !== 'public');
      const unscoped = await count('match $e isa object;');
      assert.equal(unscoped, fixture.entities.length);
      const root = 'g0_a:1:product:p0';
      const result = await boundedPaths(root, { workspace: 'g0_a', version: 1, publicOnly: true });
      assert(!result.includes('g0_a:1:material:m0')); // public endpoint behind hidden intermediate
      assert(!result.some(k => k.startsWith('g0_b:') || k.startsWith('g0_a:2:')));
      const projection = rows(await read('match $e isa object, has workspace "g0_a", has model-version 1, has visibility "public", has identity $k; fetch { "key": $k };'));
      assert(projection.every(x => !('amount' in x)));
      await write('match $e isa product, has identity "g0_a:1:product:p2"; update $e has visibility "private";');
      try {
        const revoked = await boundedPaths(root, { workspace: 'g0_a', version: 1, publicOnly: true });
        assert(!revoked.includes('g0_a:1:material:m3')); assert(!revoked.includes('g0_a:1:product:p2'));
      } finally { await write('match $e isa product, has identity "g0_a:1:product:p2"; update $e has visibility "public";'); }
      return { status: 'partial', summary: 'Adapter predicate/projection policy passes cross-scope, hidden-property, hidden-intermediate and revoke negative cases; raw admin connection bypasses policy and search policy remains untested', evidence: [{ adminUnscopedCount: unscoped, hiddenFixtureObjects: hidden.length, publicPaths: result, projectionCount: projection.length, revocationReadbackPassed: true }] };
    });
    await check(8, 'mixed', async () => {
      // PUT is engine upsert; @key handles races. Discarding the successful response models lost acknowledgement only.
      const command = 'put $o isa operation, has identity "idempotent-request", has amount 1;';
      await write(command); await write(command);
      const actual = await count('match $o isa operation, has identity "idempotent-request", has amount 1;');
      assert.equal(actual, 1);
      const key = fixture.entities[0].key;
      const mutateOnce = amount => write(`match $e isa ${fixture.entities[0].kind}, has identity ${q(key)}; not { $existing isa operation, has identity "atomic-request"; }; insert $o isa operation, has identity "atomic-request", has amount 1; update $e has amount ${amount};`);
      await mutateOnce(789); // Commit response intentionally not retained by the caller.
      await mutateOnce(790); // Reusing the request id cannot apply a second domain value.
      const domain = rows(await read(`match $e isa object, has identity ${q(key)}, has amount $n; fetch { "amount": $n };`))[0]?.amount;
      assert.equal(domain, 789);
      assert.equal(await count('match $o isa operation, has identity "atomic-request";'), 1);
      return { status: 'partial', summary: 'Native PUT and atomic operation marker/domain update remain once after replay and discarded acknowledgement; real transport loss not injected', evidence: [{ replayCount: 2, markerCount: actual, atomicMarkerCount: 1, domainValueAfterDifferentPayloadReplay: domain }] };
    });
    await check(9, 'mixed', async () => {
      const id = await open('write');
      try { await query(id, 'insert $o isa operation, has identity "interrupted-write", has amount 1;'); }
      finally { await close(id); }
      assert.equal(await count('match $o isa operation, has identity "interrupted-write";'), 0);
      const snapshot = { schema: await request(`/v1/databases/${safe.database}/schema`, undefined, 'GET'), entities: [], relations: [], supplies: [], models: [], operations: [] };
      for (const kind of ['product', 'material', 'supplier']) {
        const actual = rows(await read(`match $e isa ${kind}, has identity $k, has workspace $w, has model-version $v, has display-name $n, has visibility $p, has amount $a; fetch { "key": $k, "workspace": $w, "version": $v, "name": $n, "visibility": $p, "value": $a };`));
        snapshot.entities.push(...actual.map(e => ({ ...e, kind })));
      }
      snapshot.relations = rows(await read('match $r isa composition, links (parent: $p, child: $c), has identity $k, has workspace $w, has model-version $v, has authority $a, has amount $n; $p has identity $pk; $c has identity $ck; fetch { "key": $k, "workspace": $w, "version": $v, "authority": $a, "quantity": $n, "from": $pk, "to": $ck };'));
      snapshot.supplies = rows(await read('match $r isa supply, links (supplier: $s, material: $m, product: $p), has identity $k, has workspace $w, has model-version $v; $s has identity $sk; $m has identity $mk; $p has identity $pk; fetch { "key": $k, "workspace": $w, "version": $v, "supplier": $sk, "material": $mk, "product": $pk };'));
      snapshot.models = rows(await read('match $m isa model, has identity $k, has workspace $w, has model-version $v, has state $s; fetch { "key": $k, "workspace": $w, "version": $v, "state": $s };'));
      snapshot.operations = rows(await read('match $o isa operation, has identity $k, has amount $n; fetch { "key": $k, "amount": $n };'));
      await mkdir(outputDir, { recursive: true });
      const exportPath = join(outputDir, `${safe.database}-export.json`);
      await writeFile(exportPath, JSON.stringify(snapshot, null, 2));
      const restored = `${safe.database}_restore`;
      await request(`/v1/databases/${restored}`);
      resources.restoredDatabase = restored;
      await transaction('schema', tx => query(tx, snapshot.schema), restored);
      await transaction('write', async tx => {
        await query(tx, `insert ${snapshot.entities.map((e,i) => entityInsert(e, `$e${i}`)).join('\n')}`);
        const kinds = new Map(snapshot.entities.map(e => [e.key, e.kind]));
        for (const r of snapshot.relations) await query(tx, `match $p isa ${kinds.get(r.from)}, has identity ${q(r.from)}; $c isa ${kinds.get(r.to)}, has identity ${q(r.to)}; insert $r isa composition, links (parent: $p, child: $c), has identity ${q(r.key)}, has workspace ${q(r.workspace)}, has model-version ${r.version}, has authority ${q(r.authority)}, has amount ${r.quantity};`);
        for (const r of snapshot.supplies) await query(tx, `match $s isa supplier, has identity ${q(r.supplier)}; $m isa material, has identity ${q(r.material)}; $p isa product, has identity ${q(r.product)}; insert $r isa supply, links (supplier: $s, material: $m, product: $p), has identity ${q(r.key)}, has workspace ${q(r.workspace)}, has model-version ${r.version};`);
        for (const m of snapshot.models) await query(tx, `insert $m isa model, has identity ${q(m.key)}, has workspace ${q(m.workspace)}, has model-version ${m.version}, has state ${q(m.state)};`);
        for (const o of snapshot.operations) await query(tx, `insert $o isa operation, has identity ${q(o.key)}, has amount ${o.amount};`);
      }, restored);
      const compareQueries = recoveryQueries;
      assert.equal(normalizeSchema(await request(`/v1/databases/${restored}/schema`, undefined, 'GET')), normalizeSchema(snapshot.schema));
      const before = [];
      for (const text of compareQueries) {
        const source = rows(await read(text));
        const destination = rows(await transaction('read', tx => query(tx, text), restored));
        assert.deepEqual(destination, source); before.push(source);
      }
      const inspect = JSON.parse((await execFile('docker', ['inspect', resources.container], { timeout: 15000 })).stdout)[0];
      assert.equal(inspect.Config.Labels['io.metaontoos.g0'], '20261023');
      assert.equal(inspect.Config.Labels['io.metaontoos.g0.engine'], 'typedb');
      resources.imageId = inspect.Image;
      resources.limits = { nanoCpus: inspect.HostConfig.NanoCpus, memoryBytes: inspect.HostConfig.Memory };
      assert.equal(inspect.HostConfig.PortBindings['8000/tcp'][0].HostIp, '127.0.0.1');
      assert.equal(inspect.HostConfig.PortBindings['8000/tcp'][0].HostPort, '56641');
      const restartStart = performance.now();
      await execFile('docker', ['restart', resources.container], { timeout: 45000 });
      for (let attempt = 0; ; attempt++) {
        try { await request('/v1/version', undefined, 'GET'); break; }
        catch (error) { if (attempt >= 480) throw error; await new Promise(resolve => setTimeout(resolve, 250)); }
      }
      token = (await request('/v1/signin', { username, password })).token;
      for (const [i, text] of compareQueries.entries()) {
        assert.deepEqual(rows(await read(text)), before[i]);
        assert.deepEqual(rows(await transaction('read', tx => query(tx, text), restored)), before[i]);
      }
      metrics.restartAndReadbackMs = performance.now() - restartStart;
      return { status: 'partial', summary: 'Closed write rolled back; HTTP logical export of schema/all modeled authority data imported to fresh database and exact readback survived owned-container restart; native binary backup and hard crash not injected', evidence: [{ uncommittedMarkerCount: 0, exportPath, restored, exactCollectionsCompared: ['products-all-fields', 'materials-all-fields', 'suppliers-all-fields', 'composition-all-fields-and-role-links', 'supply-all-fields-and-role-links', 'models-all-fields', 'operation-markers'], normalizedSchemaCompared: true, counts: before.map(x => x.length), restartAndReadbackMs: metrics.restartAndReadbackMs, exportLayer: 'adapter', containerRestarted: resources.container }] };
    });
    await check(10, 'platform', async () => {
      const before = await count('match $r isa composition, has authority "platform";');
      const source = fixture.relations.find(r => r.authority === 'source');
      assert(source, 'source fixture relation required');
      const identity = `${source.workspace}:${source.version}:composition:${source.id}`;
      await write(`match $r isa composition, has identity ${q(identity)}, has authority "source"; update $r has amount 7;`);
      assert.equal(await count(`match $r isa composition, has identity ${q(identity)}, has amount 7;`), 1);
      await write(`match $r isa composition, has identity ${q(identity)}, has authority "source"; delete $r;`);
      assert.equal(await count(`match $r isa composition, has identity ${q(identity)};`), 0);
      await write(relationInsert(source));
      assert.equal(await count('match $r isa composition, has authority "platform";'), before);
      return { status: 'partial', summary: 'Adapter source update/delete/rebuild persisted while platform-owned relation count stayed intact; raw-source revision ledger and mapping-change conflict protocol remain gaps', evidence: [{ platformBefore: before, platformAfter: before, sourceUpdatedThenDeletedAndRebuilt: identity }] };
    });
    await check(11, 'mixed', async () => {
      const id = await open('schema'); let lockError;
      try { await request(`/v1/transactions/${id}/rollback`); try { const writer = await open('write'); await close(writer); } catch (error) { lockError = error.message; } }
      finally { await close(id); }
      const writer = await open('write'); await close(writer);
      return { status: 'partial', summary: 'Dependency-free Node HTTP domain adapter executed; schema lock after rollback recorded, explicit close releases it; upgrade and production operations not qualified', evidence: [{ server: version, protocol: 'TypeDB HTTP v1', schemaRollbackWriterError: lockError ?? 'writer opened', explicitCloseWriterReopened: true, node: process.version }] };
    });
    await check(12, 'mixed', async () => {
      const samples = []; const t0 = performance.now();
      for (let i = 0; i < 10; i++) { const t = performance.now(); await count('match $e isa object, has workspace "g0_a", has model-version 1;'); samples.push(performance.now() - t); }
      metrics.workload = { samplesMs: samples, totalMs: performance.now() - t0, throughputPerSecond: 10000 / (performance.now() - t0), concurrency: 1 };
      const concurrentStart = performance.now();
      const concurrentCounts = await Promise.all(Array.from({ length: 4 }, () => count('match $e isa object, has workspace "g0_a", has model-version 1;')));
      const concurrentMs = performance.now() - concurrentStart;
      assert(concurrentCounts.every(n => n === fixture.entities.filter(e => e.workspace === 'g0_a' && e.version === 1).length));
      const authorizedStart = performance.now();
      await boundedPaths('g0_a:1:product:p0', { workspace: 'g0_a', version: 1, publicOnly: true });
      const authorizedMs = performance.now() - authorizedStart;
      const writeStart = performance.now();
      await write('match $o isa operation, has identity "idempotent-request"; update $o has amount 2;');
      assert.equal(await count('match $o isa operation, has identity "idempotent-request", has amount 2;'), 1);
      metrics.workload.concurrent = { concurrency: 4, counts: concurrentCounts, totalMs: concurrentMs, throughputPerSecond: 4000 / concurrentMs };
      metrics.workload.authorizedPathsMs = authorizedMs;
      metrics.workload.writeCommitAndReadbackMs = performance.now() - writeStart;
      return { status: 'partial', summary: 'Scoped serial/concurrent4, every-node-authorized paths and commit/readback timings recorded under resource quota; short synthetic run and incomplete semantic gates exclude performance winner ranking', evidence: [metrics.workload] };
    });
  } catch (error) {
    for (const item of checks) if (item.status === 'not-run') { item.summary = `Setup not completed: ${error.message}`; item.evidence = [{ setupError: error.message }]; }
  }
  const report = { engine: 'typedb', version: version?.version ?? '3.14.1', startedAt: started, finishedAt: new Date().toISOString(), resources, checks, metrics };
  await mkdir(outputDir, { recursive: true });
  await writeFile(join(outputDir, 'typedb-agent.json'), JSON.stringify(report, null, 2));
  return report;
}
