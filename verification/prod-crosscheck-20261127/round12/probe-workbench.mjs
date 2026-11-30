// What the live gateway answers on /workbench for a fresh dev-login session.
import { readFile } from 'node:fs/promises';

const raw = JSON.parse(await readFile('D:/Hermes/Runtime/MetaOntoOS/development/backend-config.json', 'utf8'));
const web = raw.webOrigin;
const login = await fetch(`${web}/metaontoos-platform/auth/dev-login`, { redirect: 'manual', headers: { Accept: 'text/html' } });
const cookie = (login.headers.getSetCookie?.() ?? []).map(value => value.split(';', 1)[0]).join('; ');
console.log('dev-login', login.status, login.headers.get('location'));

const started = Date.now();
const workbench = await fetch(`${web}/workbench`, { headers: { Cookie: cookie, Accept: 'text/html' }, redirect: 'manual' });
const html = await workbench.text();
console.log('workbench', workbench.status, `${Date.now() - started}ms`, `bytes=${html.length}`, workbench.headers.get('content-type'));
console.log('location:', workbench.headers.get('location'));
console.log('head:', html.slice(0, 400).replace(/\s+/g, ' '));
const marker = /data-metaontoos-main\s*=\s*"([A-Za-z]+)"/.exec(html);
console.log('marker:', marker ? marker[1] : 'none');
console.log('scripts:', [...html.matchAll(/src="([^"]+)"/g)].map(match => match[1]).slice(0, 5));
