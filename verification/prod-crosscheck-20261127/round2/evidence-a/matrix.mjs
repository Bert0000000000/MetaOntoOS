import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const args = Object.fromEntries(process.argv.slice(2).reduce((a, v, i, arr) => {
  if (v.startsWith('--')) a.push([v.slice(2), arr[i + 1]]);
  return a;
}, []));
const here = path.dirname(fileURLToPath(import.meta.url));
const casesFile = path.resolve(args.cases);
const outFile = path.resolve(args.out);
const evDir = here;

const cfg = JSON.parse(fs.readFileSync('D:/Hermes/Runtime/MetaOntoOS/development/backend-config.json', 'utf8'));
const TOKEN = cfg.apiToken;
const BASE = process.env.MATRIX_BASE || 'http://127.0.0.1:3104';
const COOKIES = {
  valid: 'metaontoos_session=9p7WHAHNnPPXHGwR1GL9TB_JnTWDOqdaoaM36_qcf-U',
  legacy: 'metaontoos_session=r6VT604Vdr4P5J1V0tCWBgrBYhMErJXYp4OzwbTg68E',
  bad: 'metaontoos_session=invalid-invalid-invalid-invalid-invalid',
};
const cases = JSON.parse(fs.readFileSync(casesFile, 'utf8'));
const results = [];

for (const c of cases) {
  const headers = { accept: 'application/json' };
  const cookie = c.cookie || 'valid';
  if (cookie !== 'none' && COOKIES[cookie]) headers.cookie = COOKIES[cookie];
  const tokenMode = c.token || 'valid';
  if (tokenMode === 'valid') headers.authorization = `Bearer ${TOKEN}`;
  else if (tokenMode === 'bad') headers.authorization = 'Bearer deadbeefdeadbeefdeadbeefdeadbeefdeadbeefdeadbeefdeadbeefdeadbeef';
  const originMode = c.origin || 'valid';
  if (originMode === 'valid') {
    if (!['GET', 'HEAD', 'OPTIONS'].includes(c.method)) headers.origin = 'http://127.0.0.1:3103';
  } else if (originMode === 'bad') headers.origin = 'https://evil.example';
  for (const [k, v] of Object.entries(c.headers || {})) headers[k.toLowerCase()] = v;
  let body;
  if (Object.hasOwn(c, 'body') && c.body !== null && c.body !== undefined) {
    const ct = c.contentType || 'json';
    body = typeof c.body === 'string' ? c.body : JSON.stringify(c.body);
    if (ct === 'json') headers['content-type'] = 'application/json';
    if (ct === 'text') headers['content-type'] = 'text/plain';
  }
  const url = (c.base || BASE) + c.path;
  const t0 = performance.now();
  let res, text, status, contentType, err;
  try {
    res = await fetch(url, { method: c.method, headers, body, redirect: 'manual', signal: AbortSignal.timeout(65000) });
    status = res.status;
    contentType = res.headers.get('content-type') || '';
    const buf = Buffer.from(await res.arrayBuffer());
    text = buf.toString('utf8');
    const snippet = text.replace(/\s+/g, ' ').slice(0, 300);
    const ms = Math.round(performance.now() - t0);
    const hdrLines = [`HTTP ${res.status}`, `content-type: ${contentType}`, `content-length: ${buf.length}`,
      ...['x-request-id', 'cache-control', 'www-authenticate', 'vary', 'access-control-allow-origin'].map(k => res.headers.get(k) ? `${k}: ${res.headers.get(k)}` : null).filter(Boolean)];
    fs.writeFileSync(path.join(evDir, `${c.id}.body.json`), text);
    fs.writeFileSync(path.join(evDir, `${c.id}.headers.txt`), hdrLines.join('\n') + '\n');
    const expect = c.expect || [200];
    const verdict = expect.includes(status) ? 'PASS' : expect.includes(0) ? 'INFO' : 'FAIL';
    results.push({ id: c.id, area: c.area, base: c.base || BASE, method: c.method, path: c.path, note: c.note || '', http: status, contentType, bytes: buf.length, ms, verdict, expect: expect.join(','), snippet, evidence: [`${c.id}.body.json`, `${c.id}.headers.txt`] });
    console.log(`${c.id.padEnd(34)} ${c.method.padEnd(6)} ${String(status).padStart(4)} ${verdict.padEnd(5)} ${String(buf.length).padStart(6)}B ${String(ms).padStart(5)}ms  ${snippet.slice(0, 120)}`);
  } catch (e) {
    err = e;
    const ms = Math.round(performance.now() - t0);
    results.push({ id: c.id, area: c.area, method: c.method, path: c.path, note: c.note || '', http: 0, contentType: '', bytes: 0, ms, verdict: 'FAIL', expect: (c.expect || [200]).join(','), snippet: `FETCH_ERROR ${e.name}: ${e.message}`.slice(0, 300), evidence: [] });
    console.log(`${c.id.padEnd(34)} ${c.method.padEnd(6)} ERR  ${e.name}: ${e.message}`);
  }
}
fs.writeFileSync(outFile, JSON.stringify(results, null, 1));
const n = results.length, pass = results.filter(r => r.verdict === 'PASS').length, fail = results.filter(r => r.verdict === 'FAIL').length, info = n - pass - fail;
console.log(`TOTAL=${n} PASS=${pass} FAIL=${fail} INFO=${info}`);
