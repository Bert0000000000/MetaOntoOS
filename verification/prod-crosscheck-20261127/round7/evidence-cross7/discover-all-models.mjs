// Round7 discovery 3: find any published semantic object type with more than 1000 rows.
import { login, makeCaller, save } from './lib.mjs';

const { cookie } = await login();
const call = makeCaller(cookie);
const catalog = await call('/semantic-data-api/catalog');
const catModels = catalog.body?.models ?? [];
const out = { generatedAt: new Date().toISOString(), scanned: 0, nonEmpty: [], byModel: [] };

async function totalsFor(entry) {
  const version = entry.model.version, modelId = entry.model.modelId;
  const rows = [];
  for (const t of entry.objectTypes ?? []) {
    const r = await call(`/semantic-data-api/objects?modelId=${encodeURIComponent(modelId)}&version=${encodeURIComponent(version)}&typeId=${encodeURIComponent(t.id)}&page=1&pageSize=1`);
    out.scanned++;
    if (r.status === 200 && (r.body?.pagination?.total ?? 0) > 0) rows.push({ typeId: t.id, name: t.name, total: r.body.pagination.total });
    else if (r.status !== 200) rows.push({ typeId: t.id, name: t.name, status: r.status, code: r.body?.code ?? null });
  }
  return rows;
}

const chunk = 3;
for (let i = 0; i < catModels.length; i += chunk) {
  const batch = catModels.slice(i, i + chunk);
  const results = await Promise.all(batch.map(async entry => {
    const rows = await totalsFor(entry);
    return { modelId: entry.model.modelId, version: entry.model.version, workspaceActive: entry.workspaceActive, rows };
  }));
  out.byModel.push(...results);
  for (const m of results) for (const r of m.rows) out.nonEmpty.push({ ...r, modelId: m.modelId, version: m.version });
}
save('discover-all-models.json', out);
console.log(JSON.stringify({ scanned: out.scanned, nonEmpty: out.nonEmpty.sort((a, b) => (b.total ?? 0) - (a.total ?? 0)) }, null, 1));
