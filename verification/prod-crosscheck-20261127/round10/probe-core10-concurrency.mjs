// Round10: does the personal-runtime lease path intermittently reject reads (503) under concurrency?
// Read-only: repeated GETs of the same kernel/catalog endpoints. Results never mutate workspace state.
import { login, rawOnce, save, state } from './core10-lib.mjs';

await login();
const targets = [
  '/ontology-kernel-api/models?page=1&pageSize=5',
  '/semantic-data-api/catalog',
  '/ontology-kernel-api/models/active',
];
const batches = [];
for (let round = 0; round < 3; round += 1) {
  const results = await Promise.all(targets.flatMap((p) => [0, 1, 2].map(() => rawOnce('GET', p, { cookie: state.cookie }))));
  batches.push({
    round,
    at: new Date().toISOString(),
    results: results.map((r) => ({ path: r.path, status: r.status, durationMs: r.durationMs, ...(r.error ? { error: r.error } : {}), ...(r.status >= 400 ? { body: r.body } : {}) })),
  });
  await new Promise((r) => setTimeout(r, 400));
}
const failures = batches.flatMap((b) => b.results).filter((r) => r.status !== 200);
save('d-concurrency.json', {
  at: new Date().toISOString(),
  note: '9 concurrent reads per round x3; only failures are listed in the summary below',
  total: batches.flatMap((b) => b.results).length,
  failures,
  batches,
});
console.log(JSON.stringify({ total: batches.flatMap((b) => b.results).length, failures: failures.length, distinct: [...new Set(batches.flatMap((b) => b.results).map((r) => r.status))] }, null, 2));
