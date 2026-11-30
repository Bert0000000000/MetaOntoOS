import { login, rawFetch, save, API } from './lib.mjs';

const { cookie } = await login();
const out = { attempts: 0, first429: null, statuses: {}, sampleRetryAfter: null };
const reqs = Array.from({ length: 130 }, () => rawFetch(`${API}/semantic-data-api/status`, { headers: { accept: 'application/json', cookie, 'x-metaontoos-account-match': '0c70afbb-ec57-4b6e-ae1a-ad77a12aec4e' } }));
for (const r of await Promise.all(reqs)) {
  out.attempts += 1;
  out.statuses[r.status] = (out.statuses[r.status] ?? 0) + 1;
  if (r.status === 429 && !out.first429) out.first429 = { status: r.status, retryAfter: r.headers?.['retry-after'], body: r.body };
  if (r.headers?.['retry-after']) out.sampleRetryAfter = r.headers['retry-after'];
}
save('probe9d-rate.json', out);
console.log(JSON.stringify(out, null, 2));
