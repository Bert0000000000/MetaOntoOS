// Round10 scratch 2: parameter names per centre, knowledge combined shape, ai credential shape.
import { login, raw, save, state } from './core10-lib.mjs';

await login();
const centres = ['SHARED', 'ONTO', 'DATA', 'AI', 'APP'];
const names = ['platformName', 'language', 'timezone', 'concurrency', 'notification'];
const out = [];
for (const centre of centres) {
  for (const name of names) {
    const r = await raw('GET', `/shared-api/parameters/${centre}/${name}`, { cookie: state.cookie });
    out.push({ centre, name, status: r.status, body: r.body });
    console.log(`${centre}/${name} [${r.status}] ${JSON.stringify(r.body).slice(0, 140)}`);
  }
}
for (const [p, body] of [['/knowledge-api/combined', { query: '验收' }], ['/knowledge-api/combined', {}], ['/knowledge-api/search', { query: '验收' }], ['/knowledge-api/search', {}], ['/ai-api/model-credentials', undefined], ['/ai-api/runs?limit=5', undefined], ['/ai-api/runs?limit=0', undefined], ['/knowledge-api/documents?page=1&pageSize=0', undefined], ['/knowledge-api/documents?page=0', undefined], ['/knowledge-api/documents?page=1&pageSize=100000000', undefined]]) {
  const r = await raw(p.startsWith('/knowledge') || p.startsWith('/ai') ? 'GET' : 'GET', p, { body, cookie: state.cookie });
  out.push({ path: p, method: 'GET', status: r.status, body: r.body });
  console.log(`${p} [${r.status}] ${JSON.stringify(r.body).slice(0, 200)}`);
}
// POST variants
for (const [p, body] of [['/knowledge-api/combined', { query: '验收' }], ['/knowledge-api/combined', {}], ['/knowledge-api/search', { query: '验收' }]]) {
  const r = await raw('POST', p, { body, cookie: state.cookie });
  out.push({ path: p, method: 'POST', status: r.status, body: r.body });
  console.log(`POST ${p} [${r.status}] ${JSON.stringify(r.body).slice(0, 260)}`);
}
save('scratch2.json', out);
