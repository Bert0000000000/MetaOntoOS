#!/usr/bin/env node
/**
 * Demo identity login check (read-only, no secrets printed).
 *
 * Verifies that every identity in a credentials file can sign in to the demo stack and resolve
 * `/auth/session`. Used as a T-1 gate: a reset or a repin must not leave the documented credentials
 * stale (401) without anyone noticing.
 *
 * Usage:
 *   node scripts/demo-login-check.mjs --credentials <identity-credentials.json> \
 *     [--base http://127.0.0.1:3107] [--prefix /metaontoos-platform] [--expect 5]
 *
 * Exit: 0 = all identities pass; 1 = at least one fails or the file is unusable.
 */
import {readFileSync, existsSync} from 'node:fs';

const arg = (name, fallback = '') => {
  const index = process.argv.indexOf(`--${name}`);
  return index >= 0 && process.argv[index + 1] ? process.argv[index + 1] : fallback;
};

const base = arg('base', 'http://127.0.0.1:3107').replace(/\/$/, '');
const prefix = arg('prefix', '/metaontoos-platform').replace(/\/$/, '');
const credentialsPath = arg('credentials');
const expect = Number(arg('expect', '5'));

if (!credentialsPath || !existsSync(credentialsPath)) {
  console.error(`[ERROR] credentials file not found: ${credentialsPath || '(missing --credentials)'}`);
  process.exit(1);
}

let credentials;
try {
  credentials = JSON.parse(readFileSync(credentialsPath, 'utf8'));
} catch (error) {
  console.error(`[ERROR] credentials file is not JSON: ${error.message}`);
  process.exit(1);
}

const entries = Object.entries(credentials).filter(([, value]) => value?.email && value?.password);
if (!entries.length) {
  console.error('[ERROR] credentials file has no {email,password} entries');
  process.exit(1);
}

let failed = 0;
for (const [name, who] of entries) {
  let status = 0;
  let principal = '';
  let detail = '';
  try {
    const response = await fetch(base + prefix + '/auth/login', {
      method: 'POST',
      headers: {'content-type': 'application/json', origin: base, accept: 'application/json'},
      body: JSON.stringify({email: who.email, password: who.password}),
      redirect: 'manual',
      signal: AbortSignal.timeout(15000),
    });
    status = response.status;
    const cookie = (response.headers.getSetCookie?.() ?? []).map((item) => item.split(';')[0]).find((item) => item.startsWith('metaontoos_session='));
    if (status === 200 && cookie) {
      const session = await fetch(base + prefix + '/auth/session', {headers: {cookie, accept: 'application/json'}, signal: AbortSignal.timeout(15000)});
      const body = await session.json().catch(() => null);
      principal = body?.user?.principalId ?? '';
      if (session.status !== 200) status = session.status;
    }
    detail = status === 200 ? `principal=${principal}` : `HTTP ${status}`;
  } catch (error) {
    detail = String(error?.message ?? error).slice(0, 80);
  }
  const ok = status === 200 && Boolean(principal);
  if (!ok) failed += 1;
  console.log(`[${ok ? 'PASS' : 'FAIL'}] ${name} ${who.email} — ${detail}`);
}

const total = entries.length;
const summary = `身份 ${total - failed}/${total} 登录通过（期望 ${expect}）`;
console.log(summary);
const countMismatch = expect > 0 && total !== expect;
if (countMismatch) console.log(`[FAIL] 凭据文件条目数 ${total} ≠ 期望 ${expect}`);
process.exit(failed || countMismatch ? 1 : 0);
