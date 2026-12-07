// Round11 supplementary probe:
// 1) restore the asset snapshot that the lifecycle test (correctly) deleted, so the local store
//    is left in the same substance as found: one '演示设备台账' 3-row asset snapshot.
// 2) separate host cross-origin rejection (403) from backend body validation (400).
import fs from 'node:fs';
import path from 'node:path';

const BASE = 'http://127.0.0.1:3103';
const PREFIX = '/metaontoos-platform';
const ACCOUNT = '0c70afbb-ec57-4b6e-ae1a-ad77a12aec4e';
const EVID = path.join(import.meta.dirname, 'evidence-api11');
const ASSET = '9cf9aed86f8ddfcf4c817ca1f2ff7bc193b3dca5cd4580ae8a4977cdb96ad5ad.t.5ryU56S66K6-5aSH5Y-w6LSm';
const EXPECTED_SHA = '4f1dbc714623076d75fb648a2a0cd0f16721bd093de26d572909ce6e076ad16f';

const login = await fetch(BASE + PREFIX + '/auth/dev-login', { redirect: 'manual', headers: { origin: BASE } });
const cookie = (login.headers.getSetCookie?.() ?? []).map((c) => c.split(';')[0]).find((c) => c.startsWith('metaontoos_session=')) ?? '';
const H = { cookie, 'x-metaontoos-account-match': ACCOUNT, accept: 'application/json' };

async function req(method, p, body, extra = {}) {
  const headers = { ...H, ...extra };
  if (body !== undefined) headers['content-type'] = 'application/json';
  const started = Date.now();
  const r = await fetch(BASE + PREFIX + p, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), redirect: 'manual', signal: AbortSignal.timeout(20000) });
  const text = await r.text();
  let json = null; try { json = text ? JSON.parse(text) : null; } catch { /* ignore */ }
  return { status: r.status, durationMs: Date.now() - started, body: json ?? text.slice(0, 500) };
}

const out = { at: new Date().toISOString(), loginStatus: login.status };

// 1) restore snapshot
{
  const before = await req('GET', '/data-api/columnar');
  const create = await req('POST', '/data-api/columnar', { sourceKind: 'asset', assetId: ASSET }, { origin: BASE });
  const after = await req('GET', '/data-api/columnar');
  const target = after.body?.items?.find((s) => s.sourceId === ASSET) ?? null;
  out.restore = {
    beforeCount: before.body?.items?.length ?? null,
    createStatus: create.status,
    created: create.body ? { id: create.body.id, sha256: create.body.sha256, rowCount: create.body.rowCount, createdAt: create.body.createdAt } : create.body,
    afterCount: after.body?.items?.length ?? null,
    target: target ? { id: target.id, rowCount: target.rowCount, sha256: target.sha256, createdAt: target.createdAt } : null,
    shaMatchesOriginal: target?.sha256 === EXPECTED_SHA,
  };
  console.log('[RESTORE]', JSON.stringify(out.restore));
}

// 2) origin discrimination on the same POST
{
  const same = await req('POST', '/data-api/columnar', {}, { origin: BASE });
  const evil = await req('POST', '/data-api/columnar', {}, { origin: 'https://evil.example' });
  const evilGet = await req('GET', '/data-api/columnar?sourceKind=bad', undefined, { origin: 'https://evil.example' });
  out.origin = {
    sameOriginEmptyBody: { status: same.status, message: typeof same.body?.message === 'string' ? same.body.message.slice(0, 80) : '' },
    crossOriginEmptyBody: { status: evil.status, message: typeof evil.body?.message === 'string' ? evil.body.message.slice(0, 80) : '' },
    crossOriginGetBadParam: { status: evilGet.status },
  };
  console.log('[ORIGIN]', JSON.stringify(out.origin));
}

fs.writeFileSync(path.join(EVID, 'supp11.json'), JSON.stringify(out, null, 2));
