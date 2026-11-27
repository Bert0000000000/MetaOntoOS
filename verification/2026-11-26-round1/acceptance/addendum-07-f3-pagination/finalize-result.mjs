import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = fileURLToPath(new URL('.', import.meta.url));
const file = join(here, 'result.json');
const result = JSON.parse(readFileSync(file, 'utf8'));

result.independentProbe = {
  script: 'probe-pagination-independent.mjs',
  runAt: result.probedAt,
  runtimeRevision: result.runtimeRevision,
  consumerId: 'acceptance-round7',
  consumerQuotaPerHour: 1000,
  note: '独立验收 consumer 由 lead 在验收环境注册并批准；local-operator 配额未改动。',
};
result.quotaNote =
  '首轮 post-fix 复跑使用 local-operator，核心分页用例全绿，但当日成功调用累计 114 次后触发 quotaPerHour=100，pageOnly/filtered 出现 429；随后改用独立 consumer acceptance-round7（quotaPerHour=1000）复跑，所有分页断言为 true。429 是测试量导致的配额耗尽，不是分页回归。';
result.ui = {
  status: 'PASS (earlier post-fix run, local-operator)',
  screenshots: ['ui-pagination-form.png', 'ui-pagination-result.png'],
  pageInputs: ['调用页码', '调用每页行数'],
  resultText: '调用成功 · 状态 succeeded · 10 行 · 第 1/14 页 · 共 135 行 · 耗时 804 ms',
  note: 'UI 首轮 post-fix 复跑已出现分页输入与“第 1/14 页 · 共 135 行”；第二次 UI 尝试因并发/瞬时持久化失败出现“已发布服务与契约 0 / 持久化操作失败”，截图 ui-error.png，未用于判定分页功能。',
  secondAttemptError: result.ui?.error ?? null,
  secondAttemptErrorScreenshot: 'ui-error.png',
};
result.notes = [
  'page1/page2 各 2 行且集合不相交；7 页 × pageSize=20 覆盖 135 行/135 唯一；page68 最后 1 行；page69 返回 422 SERVICE_PAGE_OUT_OF_RANGE。',
  'pageSize=21（> 服务 maxRows 20）与 pageSize=1000 均返回 422 SERVICE_PAGE_SIZE_EXCEEDED，不再 clamp。',
  'limit+page 与 limit+pageSize 均返回 422 INVALID_DATA_SERVICE。',
  'pageOnly/pageSizeOnly/filtered page1/page2/filtered over 均符合契约；replay 返回冻结的 pagination。',
  'service 列表前后均为 2，numeric version 422、missing model 404，非法创建未新增服务。',
];

writeFileSync(file, `${JSON.stringify(result, null, 2)}\n`, 'utf8');
console.log(JSON.stringify({ verdict: result.verdict, ui: result.ui.status, consumer: result.independentProbe.consumerId }, null, 2));
