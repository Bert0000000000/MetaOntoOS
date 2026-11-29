// Round 5 exploration: discover identity, catalog versions, apps. Read-only except login attempts.
import { readFileSync } from 'node:fs';

const UI = 'http://127.0.0.1:3103';
const API = 'http://127.0.0.1:3104';
const BIZ = '/metaontoos-platform';
const CONFIG = 'D:/Hermes/Runtime/MetaOntoOS/development/backend-config.json';

const token = JSON.parse(readFileSync(CONFIG, 'utf8')).apiToken;
const out = (label, value) => console.log(`\n=== ${label} ===\n${value}`);

async function raw(url, init = {}) {
  const response = await fetch(url, { redirect: 'manual', ...init });
  const text = await response.text();
  return { status: response.status, headers: Object.fromEntries(response.headers), text, location: response.headers.get('location') };
}

const login = await raw(`${UI}${BIZ}/auth/dev-login`);
out('dev-login', JSON.stringify({ status: login.status, location: login.location, cookie: (login.headers['set-cookie'] || '').slice(0, 80) + '...' }));
const cookie = (login.headers['set-cookie'] || '').split(';')[0];

const session = await raw(`${API}/api/auth/session`, { headers: { Authorization: `Bearer ${token}`, Cookie: cookie, Origin: UI } });
out('session', `${session.status}\n${session.text.slice(0, 600)}`);

const catalog = await raw(`${API}/api/data/semantic/catalog`, { headers: { Authorization: `Bearer ${token}`, Cookie: cookie, Origin: UI } });
out('catalog', `${catalog.status}\n${catalog.text.slice(0, 1500)}`);

const apps = await raw(`${API}/api/application/apps/list`, {
  method: 'POST',
  headers: { Authorization: `Bearer ${token}`, Cookie: cookie, Origin: UI, 'Content-Type': 'application/json', 'x-metaontoos-application-ingress': 'human' },
  body: JSON.stringify({ limit: 20 }),
});
out('apps/list', `${apps.status}\n${apps.text.slice(0, 3000)}`);

const headerProbe = await raw(`${API}/api/auth/config`);
out('api/auth/config headers', `${headerProbe.status}\n${JSON.stringify(headerProbe.headers, null, 1)}`);
