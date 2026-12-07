// F03 复现：/ontology-kernel-api/models 全量列表耗时波动（未分页时 4–11s）
import { devLogin, makeClient, prefix } from './data10-lib.mjs';
const s = await devLogin();
const { call } = makeClient({ cookie: s.cookie });
const K = prefix + '/ontology-kernel-api';
for (const p of ['/models', '/models/active', '/models?page=1&pageSize=20']) {
  for (let i = 0; i < 3; i++) {
    const r = await call('GET', K + p);
    console.log(p, 'try', i + 1, 'status', r.status ?? 'ERR:' + (r.error ?? '?'), 'ms', r.durationMs ?? '-', 'bytes', r.bytes ?? '-');
  }
}
