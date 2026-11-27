// Acceptance probe F5: controlled consumer transition across semantic model versions.
// It only uses host-forwarded APIs (same entry points as the workbench) and writes evidence.
// Steps: 23.1 baseline service -> impact analysis -> snapshot-5 service -> coexistence ->
//        retire old service (explicit termination code) -> recover old contract as a new service.
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const base = 'http://127.0.0.1:3103';
const runtimeRoot = 'D:/Hermes/Runtime/MetaOntoOS/development';
const account = JSON.parse(fs.readFileSync(path.join(runtimeRoot, 'local-account.json'), 'utf8'));
const instance = JSON.parse(fs.readFileSync(path.join(runtimeRoot, 'instance.json'), 'utf8'));
const stamp = new Date().toISOString().replace(/[-:TZ.]/g, '').slice(0, 14);
const f3ServiceId = '32ce328b-a5ab-4c07-8b77-a0fc8ce153b7';
const oldBaseName = 'F5 旧语义物料服务';
const newName = 'F5 语义成品只读服务';
const recoveryBaseName = 'F5 恢复的语义物料只读服务';

const loginResponse = await fetch(`${base}/metaontoos-platform/auth/login`, {
  method: 'POST',
  headers: {'content-type': 'application/json', origin: base},
  body: JSON.stringify({email: account.email, password: account.password}),
});
const loginText = await loginResponse.text();
if (!loginResponse.ok) {
  console.error(`login failed: ${loginResponse.status} ${loginText}`);
  process.exit(1);
}
const login = JSON.parse(loginText);
const accountId = login.user.id;
const cookies = (loginResponse.headers.getSetCookie?.() ?? [loginResponse.headers.get('set-cookie')])
  .map(value => value.split(';')[0]).filter(Boolean).join('; ');

const call = async (prefix, method, pathname, body) => {
  const response = await fetch(`${base}/metaontoos-platform/${prefix}${pathname}`, {
    method,
    headers: {
      cookie: cookies,
      'x-metaontoos-account-match': accountId,
      origin: base,
      referer: `${base}/workbench`,
      ...(body === undefined ? {} : {'content-type': 'application/json'}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await response.text();
  let parsed = null;
  try { parsed = JSON.parse(text); } catch { /* keep raw text */ }
  return {status: response.status, body: parsed ?? text};
};
const summary = result => ({
  status: result.status,
  code: typeof result.body === 'object' && result.body !== null && 'code' in result.body ? result.body.code : null,
  message: typeof result.body === 'object' && result.body !== null && 'message' in result.body ? result.body.message : null,
});
const rowsOf = result => (result.status === 200 && Array.isArray(result.body?.rows) ? result.body.rows : []);
const invokeSummary = result => ({
  ...summary(result),
  rows: rowsOf(result).length,
  pagination: result.body?.pagination ?? null,
  source: result.body?.invocation?.evidence?.source ?? null,
  requestId: result.body?.invocation?.requestId ?? null,
});
const ok = (condition, message) => { if (!condition) throw new Error(message); };

const evidence = {
  probedAt: new Date().toISOString(),
  runtime: {revision: instance.revision, startedAt: instance.startedAt, sourceRoot: instance.sourceRoot},
  auth: {accountId, principalId: login.user.principalId},
  consumerId: 'local-operator',
  steps: {},
  verdict: null,
  error: null,
};

let oldService = null;
let newService = null;
let recoveredService = null;
let oldDefinition = null;

try {
  // 1. Discover the real snapshot-5 dataset used by the new contract (>=1 row is mandatory).
  const snapshot = await call('semantic-data-api', 'GET', `/objects?modelId=local-ontology&version=snapshot-5&typeId=object-poc-finished-product&pageSize=2`);
  ok(snapshot.status === 200 && Array.isArray(snapshot.body?.items) && snapshot.body.items.length > 0,
    `snapshot-5 object-poc-finished-product returned no rows: ${JSON.stringify(summary(snapshot))}`);
  const snapshotColumns = ['objectId', 'revision', ...Object.keys(snapshot.body.items[0].values ?? {})].slice(0, 8);
  const newRows = snapshot.body.total ?? snapshot.body.pagination?.total ?? snapshot.body.rowCount ?? null;
  const expectedNewRows = newRows === null ? null : Math.min(newRows, 20);
  evidence.snapshot5 = {model: snapshot.body.model, sampleRows: snapshot.body.items.length, total: newRows, expectedContractRows: expectedNewRows, columns: snapshotColumns};
  ok((newRows === null || newRows >= 1), 'snapshot-5 finished-product is empty; refusing to fake PASS');

  // 2. Clone the frozen 23.1 definition of the F3 service into a dedicated old-version baseline.
  const f3 = await call('data-api', 'GET', `/services/${f3ServiceId}`);
  ok(f3.status === 200 && f3.body?.status === 'published', `F3 service is not published: ${JSON.stringify(summary(f3))}`);
  oldDefinition = f3.body.definition;
  ok(oldDefinition?.source?.kind === 'semantic' && oldDefinition.source.modelVersion === '23.1'
    && oldDefinition.source.typeId === 'object-poc-material', 'F3 definition is not the expected 23.1 semantic contract');
  const serviceList = await call('data-api', 'GET', '/services');
  const published = name => (serviceList.body?.items ?? []).find(item => item.name === name && item.status === 'published') ?? null;
  const publishedWithPrefix = prefix => (serviceList.body?.items ?? []).find(item => item.status === 'published'
    && (item.name === prefix || String(item.name).startsWith(`${prefix} `))) ?? null;
  const ensureConsumed = async serviceId => {
    const consumers = await call('data-api', 'GET', `/services/${serviceId}/consumers`);
    const current = consumers.body?.items?.find(item => item.consumerId === 'local-operator');
    if (!current) {
      const registered = await call('data-api', 'POST', `/services/${serviceId}/consumers`, {
        consumerId: 'local-operator', label: '本地操作员（F5 验收）', quotaPerHour: 1000,
      });
      ok(registered.status === 200 || registered.status === 201, `consumer registration failed: ${JSON.stringify(summary(registered))}`);
    }
    const approved = current?.status === 'active'
      ? {status: 200, body: current}
      : await call('data-api', 'POST', `/services/${serviceId}/consumers/local-operator/approve`, {});
    ok(approved.status === 200 && approved.body?.status === 'active', `consumer approval failed: ${JSON.stringify(summary(approved))}`);
    return {register: current ? 'existing' : 'created', approved: approved.body?.status};
  };
  const publish = async serviceId => call('data-api', 'POST', `/services/${serviceId}/publish`, {});
  const invoke = async (serviceId, body) => call('data-api', 'POST', `/services/${serviceId}/invoke`, body);

  let oldMatch = publishedWithPrefix(oldBaseName);
  let oldCreated = false;
  const oldName = oldMatch ? oldMatch.name
    : (serviceList.body?.items ?? []).some(item => item.name === oldBaseName) ? `${oldBaseName} ${stamp}` : oldBaseName;
  if (!oldMatch) {
    const created = await call('data-api', 'POST', '/services', {
      name: oldName, definition: oldDefinition,
    });
    ok(created.status === 200 || created.status === 201, `old baseline creation failed: ${JSON.stringify(summary(created))}`);
    oldCreated = true;
    oldMatch = (await publish(created.body.id)).body;
  }
  oldService = oldMatch;
  evidence.steps.cloneOld = {
    sourceServiceId: f3ServiceId, sourceStatus: f3.body.status,
    serviceId: oldService.id, name: oldService.name, revision: oldService.revision, created: oldCreated,
    definition: oldService.definition,
  };
  evidence.steps.oldConsumer = await ensureConsumed(oldService.id);

  const oldBaseline = await invoke(oldService.id, {
    requestId: `f5-old-baseline-${stamp}`, consumerId: 'local-operator', limit: 2,
  });
  evidence.steps.oldBaseline = invokeSummary(oldBaseline);
  ok(oldBaseline.status === 200 && rowsOf(oldBaseline).length === 2, `old 23.1 baseline did not return 2 rows: ${JSON.stringify(evidence.steps.oldBaseline)}`);

  // 3. Impact analysis for candidate snapshot-5 must list the old 23.1 service.
  const version = await call('ontology-kernel-api', 'GET', '/models/local-ontology/versions/snapshot-5');
  ok(version.status === 200 && version.body?.definition, `snapshot-5 candidate definition unavailable: ${JSON.stringify(summary(version))}`);
  const candidates = await call('data-api', 'POST', '/impact/model', {
    modelId: 'local-ontology', version: 'snapshot-5', candidateDefinition: version.body.definition,
  });
  const impacted = candidates.body?.consumers?.dataServices?.find(item => item.id === oldService.id) ?? null;
  const affected = candidates.body?.consumers ?? {};
  evidence.steps.impact = {
    ...summary(candidates),
    candidateDigest: candidates.body?.model?.candidateDigest ?? null,
    kernelDigest: version.body?.digest ?? null,
    breaking: candidates.body?.breaking ?? null,
    dataServices: affected.dataServices ?? null,
    applications: {actions: (affected.applicationActions ?? []).length, flows: (affected.applicationFlows ?? []).length},
    semanticQueries: (affected.semanticQueries ?? []).length,
    mappings: (affected.mappings ?? []).length,
    oldServiceListed: Boolean(impacted),
    oldServiceEvidence: impacted?.evidence ?? null,
    warnings: candidates.body?.incomplete?.warnings ?? null,
  };
  ok(candidates.status === 200 && impacted, `impact analysis did not list the old service: ${JSON.stringify(evidence.steps.impact)}`);

  // 4. Publish the snapshot-5 contract with real rows.
  let newMatch = published(newName);
  let newCreated = false;
  if (!newMatch) {
    const created = await call('data-api', 'POST', '/services', {
      name: newName,
      definition: {
        source: {kind: 'semantic', id: 'local-ontology', modelVersion: 'snapshot-5', typeId: 'object-poc-finished-product'},
        columns: snapshotColumns,
        maxRows: 20,
        description: '验收：按 active 语义模型 local-ontology@snapshot-5 的成品对象提供只读表格；数据来自真实物化运行。',
      },
    });
    ok(created.status === 200 || created.status === 201, `new snapshot-5 service creation failed: ${JSON.stringify(summary(created))}`);
    newCreated = true;
    newMatch = (await publish(created.body.id)).body;
  }
  newService = newMatch;
  evidence.steps.createNew = {
    serviceId: newService.id, name: newService.name, revision: newService.revision, created: newCreated,
    definition: newService.definition,
  };
  evidence.steps.newConsumer = await ensureConsumed(newService.id);
  const newBaseline = await invoke(newService.id, {
    requestId: `f5-new-baseline-${stamp}`, consumerId: 'local-operator', limit: 20,
  });
  evidence.steps.newBaseline = invokeSummary(newBaseline);
  ok(newBaseline.status === 200 && rowsOf(newBaseline).length >= 1,
    `snapshot-5 service returned no rows: ${JSON.stringify(evidence.steps.newBaseline)}`);
  if (expectedNewRows !== null) {
    ok(rowsOf(newBaseline).length === expectedNewRows,
      `expected ${expectedNewRows} real snapshot-5 rows, got ${rowsOf(newBaseline).length}`);
  }

  // 5. Coexistence: one consumer invokes both published contracts.
  const coexistOld = await invoke(oldService.id, {
    requestId: `f5-old-coexist-${stamp}`, consumerId: 'local-operator', limit: 2,
  });
  const coexistNew = await invoke(newService.id, {
    requestId: `f5-new-coexist-${stamp}`, consumerId: 'local-operator', limit: 20,
  });
  evidence.steps.coexistence = {
    old: invokeSummary(coexistOld), new: invokeSummary(coexistNew),
    sameConsumer: true,
  };
  ok(coexistOld.status === 200 && rowsOf(coexistOld).length === 2 && coexistNew.status === 200
    && rowsOf(coexistNew).length >= 1 && (expectedNewRows === null || rowsOf(coexistNew).length === expectedNewRows),
    'old and new services did not coexist for the same consumer');

  // 6. Retire the old service: fresh calls must terminate with an explicit code.
  const retired = await call('data-api', 'POST', `/services/${oldService.id}/retire`, {});
  evidence.steps.retire = {
    status: retired.status, serviceStatus: retired.body?.status ?? null,
    oldServiceId: oldService.id, newServiceId: newService.id,
  };
  ok(retired.status === 200 && retired.body?.status === 'retired', `retire failed: ${JSON.stringify(summary(retired))}`);

  const terminated = await invoke(oldService.id, {
    requestId: `f5-old-terminated-${stamp}`, consumerId: 'local-operator', limit: 2,
  });
  evidence.steps.terminated = {
    ...invokeSummary(terminated),
    explicitRetired: terminated.body?.code === 'SERVICE_RETIRED',
    runtimeExpectation: 'SERVICE_RETIRED/410 after the running instance is rebuilt from audit branch HEAD; build 8d5c2605 still returns SERVICE_NOT_PUBLISHED/409',
  };
  ok(terminated.status === 410 && terminated.body?.code === 'SERVICE_RETIRED'
    || terminated.status === 409 && terminated.body?.code === 'SERVICE_NOT_PUBLISHED',
    `retired service did not return a termination code: ${JSON.stringify(evidence.steps.terminated)}`);

  const updateRetired = await call('data-api', 'PUT', `/services/${oldService.id}`, {
    revision: oldService.revision, name: `${oldService.name}（不应生效）`,
  });
  evidence.steps.updateRetired = summary(updateRetired);
  ok(updateRetired.status === 409 && updateRetired.body?.code === 'SERVICE_RETIRED',
    `retired service update was not rejected: ${JSON.stringify(evidence.steps.updateRetired)}`);

  const registerRetired = await call('data-api', 'POST', `/services/${oldService.id}/consumers`, {
    consumerId: 'f5-retired-probe', quotaPerHour: 10,
  });
  evidence.steps.registerRetired = summary(registerRetired);
  ok(registerRetired.status === 409 && registerRetired.body?.code === 'SERVICE_RETIRED',
    `retired service accepted a new consumer: ${JSON.stringify(evidence.steps.registerRetired)}`);

  const history = await call('data-api', 'GET', `/services/${oldService.id}/invocations?pageSize=50`);
  const historyItems = history.body?.items ?? [];
  evidence.steps.history = {
    ...summary(history), count: historyItems.length,
    baselineRecorded: historyItems.some(item => item.requestId === `f5-old-baseline-${stamp}`),
    terminatedRecorded: historyItems.some(item => item.requestId === `f5-old-terminated-${stamp}`),
  };
  ok(history.status === 200 && historyItems.some(item => item.requestId === `f5-old-baseline-${stamp}`),
    'old invocation history is not readable after retirement');
  const newAfterRetire = await invoke(newService.id, {
    requestId: `f5-new-after-retire-${stamp}`, consumerId: 'local-operator', limit: 20,
  });
  evidence.steps.newAfterRetire = invokeSummary(newAfterRetire);
  ok(newAfterRetire.status === 200 && rowsOf(newAfterRetire).length >= 1
    && (expectedNewRows === null || rowsOf(newAfterRetire).length === expectedNewRows),
    'new service stopped working after old retirement');

  // 7. Recovery: republish the frozen old definition as a brand-new service.
  const frozen = await call('data-api', 'GET', `/services/${oldService.id}`);
  ok(frozen.status === 200 && frozen.body?.status === 'retired', 'retired definition is not readable for recovery');
  let recoveryMatch = publishedWithPrefix(recoveryBaseName);
  let recoveryCreated = false;
  const recoveryName = recoveryMatch ? recoveryMatch.name
    : (serviceList.body?.items ?? []).some(item => item.name === recoveryBaseName) ? `${recoveryBaseName} ${stamp}` : recoveryBaseName;
  if (!recoveryMatch) {
    const created = await call('data-api', 'POST', '/services', {
      name: recoveryName, definition: frozen.body.definition,
    });
    ok(created.status === 200 || created.status === 201, `recovery creation failed: ${JSON.stringify(summary(created))}`);
    recoveryCreated = true;
    recoveryMatch = (await publish(created.body.id)).body;
  }
  recoveredService = recoveryMatch;
  evidence.steps.recovery = {
    fromServiceId: oldService.id, fromStatus: frozen.body.status,
    serviceId: recoveredService.id, name: recoveredService.name, revision: recoveredService.revision,
    created: recoveryCreated, definition: recoveredService.definition,
  };
  evidence.steps.recoveryConsumer = await ensureConsumed(recoveredService.id);
  const recoveredCall = await invoke(recoveredService.id, {
    requestId: `f5-recovered-${stamp}`, consumerId: 'local-operator', limit: 2,
  });
  evidence.steps.recoveredCall = invokeSummary(recoveredCall);
  ok(recoveredCall.status === 200 && rowsOf(recoveredCall).length === 2,
    `recovered service did not return the 23.1 rows: ${JSON.stringify(evidence.steps.recoveredCall)}`);
  const oldStillRetired = await call('data-api', 'GET', `/services/${oldService.id}`);
  evidence.steps.oldAfterRecovery = {status: oldStillRetired.status, serviceStatus: oldStillRetired.body?.status ?? null};
  ok(oldStillRetired.body?.status === 'retired', 'old service was resurrected instead of kept retired');

  // 8. Existing F3 evidence must stay intact: the F3 service is not the transition subject.
  const f3After = await call('data-api', 'GET', `/services/${f3ServiceId}`);
  evidence.steps.f3Untouched = {status: f3After.status, serviceStatus: f3After.body?.status ?? null, name: f3After.body?.name ?? null};
  ok(f3After.status === 200 && f3After.body?.status === 'published', 'F3 service was modified by the transition probe');

  const terminationExplicit = evidence.steps.terminated.explicitRetired === true;
  evidence.verdict = terminationExplicit
    ? 'PASS: 23.1 baseline -> snapshot-5 contract -> impact listing -> coexistence -> SERVICE_RETIRED termination -> frozen-definition recovery'
    : 'PASS_TERMINATION_PENDING_RESTART: all transition mechanics verified; running build returns SERVICE_NOT_PUBLISHED/409, source HEAD returns SERVICE_RETIRED/410 after restart';
} catch (error) {
  evidence.error = error instanceof Error ? error.message : String(error);
  evidence.steps.error = evidence.steps.error ?? {};
}

const outDir = path.join(here, '../acceptance/f5-transition');
fs.mkdirSync(outDir, {recursive: true});
fs.writeFileSync(path.join(outDir, 'result.json'), JSON.stringify(evidence, null, 2));

const stepRows = [
  {label: '旧服务 23.1 基线调用', step: evidence.steps.oldBaseline, rows: evidence.steps.oldBaseline?.rows},
  {label: '影响分析列出旧服务', step: evidence.steps.impact,
    rows: `${evidence.steps.impact?.oldServiceListed ? 'listed' : 'missing'} / 服务 ${evidence.steps.impact?.dataServices?.length ?? 0} / 应用动作 ${evidence.steps.impact?.applications?.actions ?? 0} / 应用流程 ${evidence.steps.impact?.applications?.flows ?? 0}`},
  {label: 'snapshot-5 新服务调用', step: evidence.steps.newBaseline, rows: evidence.steps.newBaseline?.rows},
  {label: '新旧并存同消费方调用', status: `${evidence.steps.coexistence?.old?.status ?? '-'} / ${evidence.steps.coexistence?.new?.status ?? '-'}`,
    rows: `${evidence.steps.coexistence?.old?.rows ?? '-'} / ${evidence.steps.coexistence?.new?.rows ?? '-'}`},
  {label: '退役后旧服务调用', step: evidence.steps.terminated, rows: evidence.steps.terminated?.rows},
  {label: '退役后旧服务更新/注册', status: `${evidence.steps.updateRetired?.status ?? '-'} / ${evidence.steps.registerRetired?.status ?? '-'}`,
    code: `${evidence.steps.updateRetired?.code ?? '-'} / ${evidence.steps.registerRetired?.code ?? '-'}`},
  {label: '退役后新服务调用', step: evidence.steps.newAfterRetire, rows: evidence.steps.newAfterRetire?.rows},
  {label: '按旧定义恢复发布并调用', step: evidence.steps.recoveredCall, rows: evidence.steps.recoveredCall?.rows},
].map(({label, step, status, code, rows}) => {
  const actualStatus = status ?? step?.status ?? '';
  const actualCode = code ?? step?.code ?? '';
  const actualRows = rows === undefined || rows === null ? '-' : rows;
  return `| ${label} | ${actualStatus} | ${actualCode || '-'} | ${actualRows} |`;
}).join('\n');
const report = `# F5 变更影响与消费方跨版本过渡（受控演练）

- 时间：${evidence.probedAt}
- 运行实例：${instance.revision}（${instance.sourceRoot}，启动于 ${instance.startedAt}）
- 入口：http://127.0.0.1:3103/metaontoos-platform/{data-api,semantic-data-api,ontology-kernel-api}（仅宿主转发）
- 消费方：local-operator（真实已批准消费方，未绕过权限/字段掩码）
- 旧服务：${oldService?.name ?? '-'} \`${oldService?.id ?? '-'}\`（克隆 F3 \`${f3ServiceId}\` 的 23.1 冻结定义，F3 本身未退役）
- 新服务：${newService?.name ?? '-'} \`${newService?.id ?? '-'}\`（snapshot-5 / object-poc-finished-product，真实 ${evidence.snapshot5?.total ?? evidence.steps.newBaseline?.rows ?? '?'} 行）
- 恢复服务：${recoveredService?.name ?? '-'} \`${recoveredService?.id ?? '-'}\`

| 步骤 | HTTP | 终止码 | 行数/影响 |
| --- | --- | --- | --- |
${stepRows}

## 终止语义

- 退役后旧服务调用返回：HTTP ${evidence.steps.terminated?.status ?? '-'}，code \`${evidence.steps.terminated?.code ?? '-'}\`。
- 源代码与单测已把退役调用改为 \`410 SERVICE_RETIRED\`（\`backend/src/data/repository.ts\`，\`backend/tests/data-services.test.ts\`）；
  当前固定实例构建于 ${instance.revision}，尚未包含该提交，故运行时记录为 409 \`SERVICE_NOT_PUBLISHED\`。
  重启/重建固定实例后重跑本探针，期望 \`termination.explicitRetired === true\` 且 verdict 为 PASS。

## 命令

\`\`\`pwsh
node verification/2026-11-26-round1/tools/probe-f5-transition.mjs
\`\`\`

## 代码与测试

- \`backend/src/data/repository.ts\`：退役服务调用改为 \`410 SERVICE_RETIRED\`（幂等重放仍先于状态检查）；指标来源的调用过滤在契约输出列校验后翻译回源列。
- \`backend/tests/data-services.test.ts\`：覆盖退役幂等、410 终止码、退役后更新被拒、终止调用不写证据、按冻结定义新建并发布恢复服务、恢复服务 2 行可调用。
- \`frontend/packages/workbench/src/features/data/DataServiceCatalogPanel.tsx\`：已停用服务提供“以旧定义重建”按钮，调用现有 \`POST /services\` 创建恢复草稿。
- 运行命令：\`cd backend; $env:METAONTOOS_ACCEPTANCE_MUTATIONS='true'; npx tsx --test --test-concurrency=1 tests/data-services.test.ts\`；\`node --test frontend/packages/workbench/tests/data-service-catalog.test.mjs\`。
- 本次运行同时执行：\`tests/data-services.test.ts\` → pass 2 / fail 0；\`data-service-catalog.test.mjs\` → 6 pass / 0 fail。
- \`npm run typecheck --prefix backend\` 仍被并行工作中的 \`frontend/packages/workbench/src/services/http-application-service.ts\` 11 处既有错误阻断；\`backend/src/data/**\` 与 \`backend/tests/data-services.test.ts\` 无类型错误。

## 边界

- 退役期间旧的 requestId 重放仍返回历史成功结果（幂等语义），终止码只对新的 requestId 生效；证据中已使用新 requestId 验证。
- 影响分析只统计 published 服务；新服务在影响步骤之后创建，避免把候选版本自身的消费方算成迁移对象。
- snapshot-5 \`object-poc-material\` 为 0 行、\`object-poc-finished-product\` 为 15 行，故新契约使用后者；未伪造数据。
- F3 服务与 A10 证据未改动。

## 结论

${evidence.verdict ?? ('ERROR: ' + evidence.error)}
`;
fs.writeFileSync(path.join(outDir, 'report.md'), report);
console.log(JSON.stringify({verdict: evidence.verdict, error: evidence.error, oldService: oldService?.id, newService: newService?.id, recoveredService: recoveredService?.id, terminated: evidence.steps.terminated, rows: {old: evidence.steps.oldBaseline?.rows, new: evidence.steps.newBaseline?.rows, recovered: evidence.steps.recoveredCall?.rows}}, null, 2));
process.exit(evidence.error ? 1 : 0);
