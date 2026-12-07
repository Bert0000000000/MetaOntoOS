import { writeFileSync } from 'node:fs';
const BASE = 'http://127.0.0.1:3103';
const P = '/metaontoos-platform';
const ACCOUNT = '0c70afbb-ec57-4b6e-ae1a-ad77a12aec4e';
const OUT = 'verification/prod-crosscheck-20261127/round3/evidence-cross';
const APP = 'acb6ec56-66f2-461b-a041-498f579674f5';
const POLICY = 'policy-application-default';
const login = await fetch(`${BASE}${P}/auth/dev-login`, { redirect: 'manual' });
const cookie = (login.headers.getSetCookie?.() ?? []).map((v) => v.split(';')[0]).join('; ');
const H = { cookie, 'x-metaontoos-account-match': ACCOUNT, origin: BASE };
async function call(method, path, body) {
  const t = Date.now();
  const res = await fetch(`${BASE}${P}${path}`, { method, headers: { ...H, ...(body !== undefined ? { 'content-type': 'application/json' } : {}) }, body: body === undefined ? undefined : JSON.stringify(body), redirect: 'manual' });
  const text = await res.text();
  let json = null; try { json = JSON.parse(text); } catch {}
  return { status: res.status, ms: Date.now() - t, json, text: json ? undefined : text.slice(0, 300) };
}
const out = { startedAt: new Date().toISOString(), steps: [] };
const log = (label, r, extra = {}) => { out.steps.push({ label, status: r.status, ms: r.ms, body: r.json ?? r.text, ...extra }); };
const base = { objectId: 'partner', version: '1.1', actionId: 'maintain-partner', flowId: 'partner-maintenance' };
try {
  const state0 = await call('GET', '/shared-api/state');
  const st0 = state0.json?.state;
  out.before = { status: state0.status, revision: st0?.revision, policy: st0?.policies?.find((p) => p.id === POLICY)?.status };
  log('state.before', state0, { revision: st0?.revision });
  const off = await call('POST', '/shared-api/commands', { revision: st0.revision, action: 'policy-status', payload: { id: POLICY, status: 'disabled' } });
  log('policy.disabled', off, { commandRevision: off.json?.revision, commandState: off.json?.state });
  const state1 = await call('GET', '/shared-api/state');
  out.afterDisable = { status: state1.status, revision: state1.json?.state?.revision, policy: state1.json?.state?.policies?.find((p) => p.id === POLICY)?.status };
  const apps = await call('POST', '/application-api/apps/list', { limit: 10 });
  log('apps.list.policyMissing', apps, { count: apps.json?.items?.length, appStatus: apps.json?.items?.[0]?.status });
  const proposals = await call('POST', '/application-api/proposals/list', { limit: 10 });
  log('proposals.list.policyMissing', proposals, { count: proposals.json?.items?.length });
  const capNoApp = await call('POST', '/application-api/capability', base);
  log('capability.noApp.policyMissing', capNoApp, { capabilityStatus: capNoApp.json?.status, capabilityCode: capNoApp.json?.code });
  const capWithApp = await call('POST', '/application-api/capability', { ...base, appId: APP });
  log('capability.withApp.policyMissing', capWithApp, { capabilityStatus: capWithApp.json?.status, capabilityCode: capWithApp.json?.code });
  const create = await call('POST', '/application-api/proposals', { ...base, filters: [], parameters: {}, idempotencyKey: `r3-policy-missing-${Date.now()}` });
  log('proposals.create.policyMissing', create, { code: create.json?.code, message: create.json?.message });
} finally {
  const fresh = await call('GET', '/shared-api/state');
  out.restoreAttempt = { revision: fresh.json?.state?.revision, status: fresh.json?.state?.policies?.find((p) => p.id === POLICY)?.status };
  if (fresh.json?.state?.policies?.find((p) => p.id === POLICY)?.status !== 'active') {
    const on = await call('POST', '/shared-api/commands', { revision: fresh.json.state.revision, action: 'policy-status', payload: { id: POLICY, status: 'active' } });
    log('policy.active.restore', on, { commandRevision: on.json?.revision });
  }
  const final = await call('GET', '/shared-api/state');
  out.final = { status: final.status, revision: final.json?.state?.revision, policy: final.json?.state?.policies?.find((p) => p.id === POLICY)?.status };
  const cap2 = await call('POST', '/application-api/capability', base);
  log('capability.afterRestore', cap2, { capabilityStatus: cap2.json?.status, capabilityCode: cap2.json?.code });
  writeFileSync(`${OUT}/app-policy.json`, JSON.stringify(out, null, 2));
  console.log(JSON.stringify({ before: out.before, afterDisable: out.afterDisable, final: out.final, steps: out.steps.map((s) => ({ label: s.label, status: s.status, code: s.body?.code, capabilityStatus: s.capabilityStatus, count: s.count })) }, null, 2));
}
