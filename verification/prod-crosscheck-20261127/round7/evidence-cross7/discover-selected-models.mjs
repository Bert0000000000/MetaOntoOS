// Round7 discovery 4: paced totals for selected published model versions (<=120 kernel reads/min).
import { login, makeCaller, save } from './lib.mjs';

const versions = process.argv.slice(2);
const { cookie } = await login();
const call = makeCaller(cookie);
const catalog = await call('/semantic-data-api/catalog');
const catModels = catalog.body?.models ?? [];
const out = { generatedAt: new Date().toISOString(), scanned: 0, results: [] };
const sleep = ms => new Promise(r => setTimeout(r, ms));

for (const entry of catModels) {
  if (!versions.includes(entry.model.version)) continue;
  for (const t of entry.objectTypes ?? []) {
    const r = await call(`/semantic-data-api/objects?modelId=${encodeURIComponent(entry.model.modelId)}&version=${encodeURIComponent(entry.model.version)}&typeId=${encodeURIComponent(t.id)}&page=1&pageSize=1`);
    out.scanned++;
    out.results.push({ modelId: entry.model.modelId, version: entry.model.version, typeId: t.id, name: t.name, status: r.status, total: r.body?.pagination?.total ?? null, code: r.body?.code ?? null, retryAfter: r.headers?.['retry-after'] ?? null });
    if (r.status === 429) { console.error('rate limited at', out.scanned, 'retry-after', r.headers?.['retry-after']); break; }
    await sleep(120);
  }
}
save('discover-selected-models.json', out);
console.log(JSON.stringify({ scanned: out.scanned, nonEmpty: out.results.filter(r => r.status === 200 && r.total > 0), errors: out.results.filter(r => r.status !== 200) }, null, 1));
