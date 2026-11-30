import { writeFileSync } from 'node:fs';
const BASE = 'http://127.0.0.1:3103';
const PREFIX = '/metaontoos-platform';
let cookie = '';
const login = await fetch(`${BASE}${PREFIX}/auth/dev-login`, { redirect: 'manual', headers: { Origin: BASE } });
cookie = login.headers.getSetCookie().map(c => c.split(';')[0]).join('; ');
const session = await (await fetch(`${BASE}${PREFIX}/auth/session`, { headers: { Origin: BASE, Cookie: cookie } })).json();
const account = session.user.id;
const r = await fetch(`${BASE}${PREFIX}/ontology-api/objects/query`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json', Origin: BASE, Cookie: cookie, 'x-metaontoos-account-match': account },
  body: JSON.stringify({ request: { objectId: 'object-excel-demo-device-1015', mode: 'draft', page: 1, pageSize: 3 } }),
});
const body = await r.json();
const out = {
  status: r.status,
  topKeys: Object.keys(body),
  fieldKeys: body.fields ? Object.keys(body.fields[0] ?? {}) : null,
  fieldSample: body.fields ? body.fields[0] : null,
  rowKeys: body.rows ? Object.keys(body.rows[0] ?? {}) : null,
  rowSample: body.rows ? body.rows[0] : null,
  valuesType: body.rows ? typeof (body.rows[0] ?? {}).values : null,
  cellKeys: body.rows && body.rows[0] && body.rows[0].cells ? Object.keys(body.rows[0].cells[0] ?? {}) : null,
  cellSample: body.rows && body.rows[0] && body.rows[0].cells ? body.rows[0].cells[0] : null,
};
writeFileSync(process.argv[2], JSON.stringify(out, null, 2));
console.log(JSON.stringify(out, null, 2));
