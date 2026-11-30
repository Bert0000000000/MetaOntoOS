import { readFileSync } from 'node:fs';
const BASE = 'http://127.0.0.1:3103';
const PREFIX = '/metaontoos-platform';
let jar = new Map();
const remember = res => { for (const raw of res.headers.getSetCookie()) { const [p] = raw.split(';'); const i = p.indexOf('='); if (i > 0) jar.set(p.slice(0, i).trim(), p.slice(i + 1).trim()); } };
const cookie = () => [...jar].map(([k, v]) => `${k}=${v}`).join('; ');
async function call(path, { headers = {} } = {}) {
  const res = await fetch(BASE + path, { redirect: 'manual', headers: { Accept: 'application/json', Origin: BASE, ...headers, ...(jar.size ? { Cookie: cookie() } : {}) } });
  remember(res);
  const text = await res.text();
  return { status: res.status, text: text.slice(0, 400) };
}
await call(`${PREFIX}/auth/dev-login`);
const s = await call(`${PREFIX}/auth/session`);
const id = JSON.parse(s.text).user.id;
const H = { 'x-metaontoos-account-match': id };
for (const p of ['/data-api/assets', '/data-api/assets?page=1', '/data-api/assets?pageSize=100', '/data-api/integration/datasets', '/data-api/services']) {
  console.log(p, JSON.stringify(await call(PREFIX + p, { headers: H })));
}
