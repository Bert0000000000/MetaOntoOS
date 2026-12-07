// 登录并发计时实验（lead 授权：共 3 次真实无效凭据 POST，总 POST 数 8）。
// 1 次单请求记录基线耗时；随后 2 次严格并发，比较两次耗时是否出现串行化特征。
// 凭据为明显无效值（example.invalid 保留域 + 每次运行随机生成的合成密码），不猜测任何真实账号。
// 用法：node evidence/scripts/login-concurrency-probe.mjs（会消耗 3 次登录 POST，勿随意重跑）
import { writeFileSync, mkdirSync } from 'node:fs';
import { createHash, randomUUID } from 'node:crypto';
import { request as httpsRequest } from 'node:https';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const evidenceDir = resolve(here, '..');
const outDir = resolve(evidenceDir, 'auth-invalid');
mkdirSync(outDir, { recursive: true });

const HOST = '192.144.136.178';
const ORIGIN = `https://${HOST}`;
const bodyObj = { email: 'audit-probe-20261127@example.invalid', password: process.env.AUDIT_PROBE_PASSWORD || `synthetic-${randomUUID()}` };
const body = Buffer.from(JSON.stringify(bodyObj), 'utf8');
writeFileSync(resolve(outDir, 'login-invalid.body.json'), body);

const now = () => Number(process.hrtime.bigint() / 1000n) / 1000; // ms

function once(tag) {
  return new Promise((resolvePromise) => {
    const startedAt = now();
    const req = httpsRequest(
      {
        host: HOST,
        port: 443,
        path: '/metaontoos-platform/auth/login',
        method: 'POST',
        rejectUnauthorized: false,
        agent: false, // 每次新连接，避免连接复用掩盖排队
        headers: {
          Host: HOST,
          Origin: ORIGIN,
          Referer: `${ORIGIN}/website/login`,
          'Content-Type': 'application/json',
          'Content-Length': body.length,
          Accept: 'application/json',
          Connection: 'close',
        },
      },
      (res) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => {
          const endedAt = now();
          const respBody = Buffer.concat(chunks);
          const record = {
            tag,
            startedAt: Number(startedAt.toFixed(1)),
            endedAt: Number(endedAt.toFixed(1)),
            latencyMs: Number((endedAt - startedAt).toFixed(1)),
            status: res.statusCode,
            headers: res.headers,
            body: respBody.toString('utf8'),
            bodyBytes: respBody.length,
          };
          writeFileSync(resolve(outDir, `${tag}.body`), respBody);
          writeFileSync(resolve(outDir, `${tag}.hdr`), Object.entries(res.headers).map(([k, v]) => `${k}: ${Array.isArray(v) ? v.join(', ') : v}`).join('\n') + '\n');
          resolvePromise(record);
        });
      },
    );
    req.on('error', (err) => {
      const endedAt = now();
      resolvePromise({ tag, startedAt: Number(startedAt.toFixed(1)), endedAt: Number(endedAt.toFixed(1)), latencyMs: Number((endedAt - startedAt).toFixed(1)), status: 0, error: String(err), headers: {}, body: '', bodyBytes: 0 });
    });
    req.end(body);
  });
}

const single = await once('single');
await new Promise((r) => setTimeout(r, 350));

const pairStart = now();
const p1 = once('pair-a');
const p2 = once('pair-b');
const [a, b] = await Promise.all([p1, p2]);
const pairEnd = now();

const summary = {
  generatedAt: new Date().toISOString(),
  requestBodySha256: createHash('sha256').update(body).digest('hex'),
  requestBodyBytes: body.length,
  credentials: bodyObj,
  totalPostsThisScript: 3,
  single,
  pair: {
    requestedTogether: true,
    pairStart: Number(pairStart.toFixed(1)),
    pairEnd: Number(pairEnd.toFixed(1)),
    wallClockMs: Number((pairEnd - pairStart).toFixed(1)),
    a,
    b,
    startsDeltaMs: Number((a.startedAt - b.startedAt).toFixed(1)),
    latenciesDifferenceMs: Number((a.latencyMs - b.latencyMs).toFixed(1)),
    overlapMs: Number((Math.min(a.endedAt, b.endedAt) - Math.max(a.startedAt, b.startedAt)).toFixed(1)),
  },
  rateLimitSignals: [single, a, b].map((r) => ({
    tag: r.tag,
    status: r.status,
    retryAfter: r.headers?.['retry-after'] ?? null,
    rateLimit: r.headers?.['ratelimit-limit'] ?? r.headers?.['x-ratelimit-limit'] ?? null,
    setCookie: r.headers?.['set-cookie'] ?? null,
  })),
};

writeFileSync(resolve(outDir, 'login-concurrency.json'), JSON.stringify(summary, null, 2) + '\n');
console.log(JSON.stringify({
  single: { status: single.status, latencyMs: single.latencyMs, body: single.body },
  pair: {
    a: { status: a.status, latencyMs: a.latencyMs, startedAt: a.startedAt, endedAt: a.endedAt },
    b: { status: b.status, latencyMs: b.latencyMs, startedAt: b.startedAt, endedAt: b.endedAt },
    startsDeltaMs: summary.pair.startsDeltaMs,
    wallClockMs: summary.pair.wallClockMs,
    overlapMs: summary.pair.overlapMs,
  },
}, null, 2));
