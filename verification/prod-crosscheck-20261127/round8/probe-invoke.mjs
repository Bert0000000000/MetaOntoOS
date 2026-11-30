import { randomUUID } from 'node:crypto';
const BASE = 'http://127.0.0.1:3103';
const PREFIX = '/metaontoos-platform';
let jar = new Map();
const remember = res => { for (const raw of res.headers.getSetCookie()) { const [p] = raw.split(';'); const i = p.indexOf('='); if (i > 0) jar.set(p.slice(0, i).trim(), p.slice(i + 1).trim()); } };
const cookie = () => [...jar].map(([k, v]) => `${k}=${v}`).join('; ');
async function call(path, { method = 'GET', headers = {}, body } = {}) {
  const res = await fetch(BASE + path, { method, redirect: 'manual', body, headers: { Accept: 'application/json', Origin: BASE, ...headers, ...(jar.size ? { Cookie: cookie() } : {}) } });
  remember(res);
  const text = await res.text();
  let json; try { json = JSON.parse(text); } catch { json = undefined; }
  return { status: res.status, json, text };
}
await call(`${PREFIX}/auth/dev-login`);
const s = await call(`${PREFIX}/auth/session`);
const me = JSON.parse(s.text).user.id;
const H = { 'x-metaontoos-account-match': me };
const SID = '39f890e0-24a6-47af-b211-3c0bf90be885';
const detail = await call(`${PREFIX}/data-api/services/${SID}`, { headers: H });
console.log('detail', detail.status, JSON.stringify(detail.json).slice(0, 1200));
const consumers = await call(`${PREFIX}/data-api/services/${SID}/consumers`, { headers: H });
console.log('consumers', consumers.status, JSON.stringify(consumers.json).slice(0, 900));
const inv = await call(`${PREFIX}/data-api/services/${SID}/invoke`, { method: 'POST', headers: { ...H, 'Content-Type': 'application/json' }, body: JSON.stringify({ requestId: randomUUID(), page: 1, pageSize: 5 }) });
console.log('invoke', inv.status, JSON.stringify(inv.json).slice(0, 1600));
