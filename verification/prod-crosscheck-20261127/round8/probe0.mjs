#!/usr/bin/env node
// Round 8 bootstrap probe (read-only; local 3103 only). Discovers fixture ids for the 16 cross-centre chains.
import { writeFileSync } from 'node:fs';
import path from 'node:path';

const BASE = 'http://127.0.0.1:3103';
const PREFIX = '/metaontoos-platform';
const ACCOUNT = '0c70afbb-ec57-4b6e-ae1a-ad77a12aec4e';
const OUT = path.join(process.cwd(), 'verification', 'prod-crosscheck-20261127', 'round8', 'probe0.json');
let cookie = null;

async function login() {
  const res = await fetch(`${BASE}${PREFIX}/auth/dev-login`, { redirect: 'manual' });
  const sc = typeof res.headers.getSetCookie === 'function' ? res.headers.getSetCookie() : [];
  const raw = sc.find((v) => v.startsWith('metaontoos_session='));
  cookie = raw ? raw.split(';')[0] : null;
  return { status: res.status, location: res.headers.get('location'), hasCookie: Boolean(cookie) };
}

async function req(method, rel, body) {
  const headers = { accept: 'application/json', origin: BASE, 'x-metaontoos-account-match': ACCOUNT };
  if (cookie) headers.cookie = cookie;
  if (body !== undefined) headers['content-type'] = 'application/json';
  const res = await fetch(`${BASE}${rel}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), redirect: 'manual' });
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch { json = null; }
  return { status: res.status, json, text: json ? undefined : text.slice(0, 400) };
}

function pickAssets(j) {
  const items = Array.isArray(j?.items) ? j.items : Array.isArray(j) ? j : j?.assets ?? [];
  return items.map((a) => ({ id: a.id, name: a.name, kind: a.kind, rowCount: a.rowCount, status: a.status, updatedAt: a.updatedAt }));
}
function pickServices(j) {
  const items = Array.isArray(j?.items) ? j.items : Array.isArray(j) ? j : [];
  return items.map((s) => ({ id: s.id, name: s.name, status: s.status, publishedVersion: s.publishedVersion, consumerCount: s.consumers?.length }));
}

const out = { at: new Date().toISOString(), login: null, probes: {} };
out.login = await login();
out.probes.assets = await req('GET', `${PREFIX}/data-api/assets`);
out.probes.catalog = await req('GET', `${PREFIX}/semantic-data-api/catalog`);
out.probes.semanticStatus = await req('GET', `${PREFIX}/semantic-data-api/status`);
out.probes.activeModel = await req('GET', `${PREFIX}/ontology-kernel-api/models/active`);
out.probes.kernelModels = await req('GET', `${PREFIX}/ontology-kernel-api/models?page=1&pageSize=50`);
out.probes.dataServices = await req('GET', `${PREFIX}/data-api/services`);
out.probes.sharedState = await req('GET', `${PREFIX}/shared-api/state`);
out.probes.knowledgeDocs = await req('GET', `${PREFIX}/knowledge-api/documents?page=1&pageSize=20`);
out.probes.apps = await req('POST', `${PREFIX}/application-api/apps/list`, {});
out.probes.proposals = await req('POST', `${PREFIX}/application-api/proposals/list`, {});
out.probes.serviceCalls = await req('GET', `${PREFIX}/data-api/service-calls?page=1&pageSize=10`);
out.probes.integrationRuns = await req('GET', `${PREFIX}/data-api/integration/runs?page=1&pageSize=10`);
out.probes.governance = await req('GET', `${PREFIX}/data-api/governance`);

const digest = {
  login: out.login,
  statuses: Object.fromEntries(Object.entries(out.probes).map(([k, v]) => [k, v.status])),
  assets: out.probes.assets.json ? pickAssets(out.probes.assets.json) : out.probes.assets,
  catalog: out.probes.catalog.json,
  semanticStatus: out.probes.semanticStatus.json,
  activeModel: out.probes.activeModel.json,
  models: Array.isArray(out.probes.kernelModels.json?.items)
    ? out.probes.kernelModels.json.items.map((m) => ({ modelId: m.modelId, version: m.version, revision: m.revision, status: m.status, publishedAt: m.publishedAt }))
    : out.probes.kernelModels,
  services: out.probes.dataServices.json ? pickServices(out.probes.dataServices.json) : out.probes.dataServices,
  sharedKeys: out.probes.sharedState.json ? Object.keys(out.probes.sharedState.json) : null,
  sharedState: out.probes.sharedState.json,
  knowledge: out.probes.knowledgeDocs.json,
  apps: out.probes.apps.json,
  proposals: out.probes.proposals.json,
  serviceCalls: out.probes.serviceCalls.json,
  runs: out.probes.integrationRuns.json,
  governance: out.probes.governance.json,
};
writeFileSync(OUT, JSON.stringify({ out, digest }, null, 2));
console.log(JSON.stringify(digest, null, 2));
