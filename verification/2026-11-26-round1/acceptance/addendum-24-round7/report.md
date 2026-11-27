STATUS: DONE

# Addendum 24 — Round7 D1/D2/D3/F4/F5 + 发布态设备明细 + D4 独立复验

- 验收时间：2026-11-27
- 角色：product-acceptance（独立产品验收）
- 结论：D1/D2/D3/F5 **PASS**；F4/D4 **PARTIAL**；53 项统计 **51 PASS / 2 PARTIAL / 0 BLOCKED / 0 FAIL**；无 blocking finding；总体仍 **不通过**。
- 环境：HEAD `49bd1554ef63e63399e47070f4aca8625c9b13b4`（证据文档），运行态 `f405c4af4ea741d43ed4576c27e7c205306843cb`；3103/3104 healthy；迁移 0045/0046 已应用；写入前工作树干净。
- 边界：只写 `acceptance/**`；不重跑变更、不重启、不迁移、不改产品代码、不提交；设备明细与知识文档均为只读复核，旧服务 fresh 调用仅验证 410。

## 1. 逐项判定

| 项 | 判定 | 关键证据 | 说明 |
| --- | --- | --- | --- |
| D1 应用/流程/表单/任务 CRUD+发布+本体引用校验 | **PASS** | `d1-authoring-ui.json`、`d1-authoring-publish.json`；app `acb6ec56…` published rev1，`modelVersion=snapshot-5`、`objectVersion=1.1`、form/task 1/1；`backend/src/application/repository.ts` appPublish→resolveProvider/openBoundObjectReader | 应用中心真实 authoring 并发布；发布路径校验已发布快照的对象/版本 |
| D2 业务写经应用中心、回执/补偿 | **PASS** | `d1d2-app-flow.json`；proposal `0b7b1b4b…` create/confirm/execute/compensate 200；最终 `compensated`、3 条回退、两个 executionId、errorCode null | 经应用中心完成，不直写；补偿回执明确。边界：补偿为成功后显式发起，非失败触发（P3） |
| D3 AI 员工/知识库/模型、知识接入经数据中心 | **PASS** | `d3-knowledge-source.json`；无来源 422 `KNOWLEDGE_SOURCE_REQUIRED`；资产来源 200 文档 `6f41d4dc…` sourceKind asset/sourceId/sourceDigest；不存在来源 422 `INVALID_KNOWLEDGE_SOURCE` | 独立读回文档列表含资产来源文档 |
| F4 应用/AI 同本体版本、版本切换一致 | **PARTIAL** | `f4-ontology-binding.json`；app snapshot-5；员工 18fa=23.1、97e7=snapshot-5；版本详情一致 | 同版本绑定已证明；无受控本体版本切换/回退后同一消费方行为对比，按原文不判 PASS（ACC-028/ACC-046） |
| F5 影响分析→发布新版本→旧消费方过渡 | **PASS** | `f5-transition/result.json`、`f5-retired-runtime.json`、`round7-verify.json`；旧 6663 基线 2 行；新 68fd snapshot-5 15 行；影响列出 5 个 data-service；同 consumer 并存；退役 410 `SERVICE_RETIRED`；恢复 f20b 20 行 | 满足“可列出→新版本→旧消费方显式退役/恢复”的可控过渡 |
| 发布态设备明细 | **PASS（含边界）** | `ai-published-device-list.json`、`ai-device-list-published.png`、`round7-verify.json`；3 条 DEMO-E001/E002/E003，source asset/dataset/row/mappingRunId/batchId/inputDigest | `object_query` published 绑定仍 422 `BOUND_SOURCE_UNAVAILABLE`，DSH 走 `object_instances` samples/source；记 ACC-047 P2 |
| D4 AI 失败/超时/限流、密钥、出网策略 | **PARTIAL** | `d4-local/result.json`、`independent.json`、addendum-10；429/503/timeout/origin/secret 五类；5 资源 disabled | `backend/src/ai/model-network.ts` 为应用层 origin allowlist；无生产安全组/防火墙/代理与真实外部 provider 证据，保留 ACC-008/ACC-032 |

## 2. 独立探针与回归

- `round7-verify.mjs` → `round7-verify.json`（verdict true）：app/proposal/employees/oldService/newService/newReplay/restoredReplay/devices 均 200，oldFresh 410；proposal `compensated` 且 3 条回退；员工版本 23.1/snapshot-5 一致；新 68fd 15 行、恢复 f20b 20 行；设备 3 条 source 完整。
- 专用库全量 backend：`583 tests / 574 pass / 0 fail / 9 skip / exit 0 / 205.8s`；日志 `backend-full-round7.log`（UTF-16LE，130934B/728 行）；临时库 drop、配置恢复 `/postgres`，固定实例未重启。G2/G3 已 PASS，不重复计数。
- 全量测试的 9 skip 为环境相关 Neo4j 未配置，与本轮 D1–D4/F4/F5 无关。

## 3. 统计与结论

- **51 PASS / 2 PARTIAL / 0 BLOCKED / 0 FAIL**；剩余 PARTIAL：D4（生产出网/真实 provider）、F4（受控版本切换/回退）。
- 无 blocking finding；总体验收仍 **不通过**：不满足“所有 P0/P1 通过”，也不满足“有条件通过”的仅外部 Billing/已登记低风险 P2 限定。
- **PR #76**：不能改为“通过”；建议把统计更新为 51/2，并在合并说明列出 D4/F4 两项残余，不得写成生产就绪。
- 历史 §21/§22 的 F5 PARTIAL、§14 的 D1/D2 PARTIAL、§28 的 F4 记录保留为历史；以本节为准。
