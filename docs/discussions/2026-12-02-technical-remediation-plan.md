# 腾讯云生产恢复与当前 main 部署技术方案

| 项 | 内容 |
| --- | --- |
| 目标 | 腾讯云生产恢复到「客户可演示」，并把当前 main 部署上去 |
| 生产基线 | `0fbdaf69f455e48c19239d37bf51dcc15db4dbef`（2026-11-27 部署） |
| 本地 main | `bb13152c597e9418e088c2f5dc58057bd7724aa1`（2026-12-01，已推送 `origin/main`，领先 18 个提交） |
| 依据 | `verification/prod-crosscheck-20261127/report.md`、`fix-plan.md`、`docs/operations/2026-11-02-delivery-status.md`、`docs/operations/2026-11-02-production-runbook.md`、`docs/superpowers/plans/2026-11-16-ontology-object-release.md` |
| 边界 | 本文件只出方案；本轮未改代码、未执行生产写、未发布。结论标注「已验证 / 推断 / 未验证」 |
| 作者 | Atlas（技术负责人） |

## 0 结论摘要

1. **生产当前不可演示的根因是状态，不是版本。** 生产跑的还是 `0fbdaf69`，匿名面和静态资源正常，但内核没有可读取的 active 本体 head：`registration-context` 503 `MODEL_HEAD_UNAVAILABLE`，首页、本体中心、业务对象、数据服务、应用中心被同一根因阻断。`archive/model` 里的 18 个对象只是归档快照，不是 active head。
2. **本地 main 已修掉大部分 P1。** P1-04 认证串行化、P1-01 语义 1000 行截断、PROD-02 avg 溢出、LB-02 published 查询、P1-02/03/05 应用中心三项、PUB-01、LB-03 首登进度页都已在 `0fbdaf69..bb13152c` 合入；本轮复跑 backend typecheck 0 error、质量门禁 28/28 PASS、5 个相关单测文件 36/36 PASS。**但这些都还没有在生产验证。**
3. **最短路径不是「先部署再恢复」，而是「先恢复 active，再部署 main」。** 恢复是单点状态写，变量少；部署会同时改变代码与重启服务，先把状态修好，出问题更容易定位。
4. **一个关键代码事实会改变恢复方案：空 active 指针下，`activateModel` 和 `publishModel` 都不能直接把已有已发布版本设为 active。** `activateModel` 要求当前已有 active（否则 `MODEL_NOT_ACTIVE`）；`publishModel` 对 `status='published'` 的版本直接返回 `already`，不会再动指针。恢复必须**克隆一个完整模型为新 draft，再 `publishModel` 让它成为 active**；或走 Neo4j 冷恢复。详见 §1.4。
5. **不能承诺「部署完就能演示」。** 即使 active 恢复，业务对象仍只有 6 个 engine 对象有正式 release，`material/inventory/supplier/purchase-order` 的 `mode=published` 查询仍可能 422；PROD-03（无效数值整对象 422）、PROD-04（知识库来源读取失败）、PROD-05（执行策略为空）、P2-HEALTH（假 ready）仍未修。演示范围必须区分「draft 演示」与「published 演示」。
6. **四个硬依赖要先拍板：** 生产写授权与维护窗口、生产管理员登录（#91 未解）、Neo4j/PG 备份通道、GitHub Actions 账单。另有一个时间风险：生产证书报告快照 `notAfter=2026-12-02 13:21:33 GMT`（**北京时间 2026-12-02 21:21**），必须在演示前确认已自动续期。

> **2026-12-02 01:15 CST 更正（Chief 实测）：** 生产 443 当前证书 `valid_to = Dec 6 01:27:18 2026 GMT`（北京时间 **12-06 09:27**），`valid_from = Nov 29 09:27:19 2026 GMT`，说明已自动续期。报告中的「今天 21:21 到期」来自 11-27 证据快照，已过期；该风险关闭至 12-06 09:27，演示前仍需复查。

## 1 生产现状复核清单

### 1.1 基线事实

| 事实 | 状态 | 证据 |
| --- | --- | --- |
| 生产 revision = `0fbdaf69…` | 已验证 | 生产 `/_metaontoos/release.json`；11-27 报告 §1 |
| 本地 main = `bb13152c…` = `origin/main` | 已验证 | `git rev-parse HEAD` / `origin/main`，`git status -sb` 无 ahead/behind |
| 领先 18 个提交，round2–round12 | 已验证 | `git log --oneline 0fbdaf69..HEAD` |
| 改动面：backend 21、workbench 12、host 15、测试 34 个文件 | 已验证 | `git diff --name-only` 统计 |
| `0fbdaf69..HEAD` 无数据库迁移变更 | 已验证 | `git diff --name-only 0fbdaf69..HEAD -- backend/migrations` 为空；manifest 仍 49 个，最新 `0046_knowledge_data_source.sql`，且 0046 是 `0fbdaf69` 的祖先 |
| 当前 main 本地质量门禁 28/28 PASS | 已验证 | 本轮 `node scripts/quality-gate.mjs`；backend `tsc --noEmit` 退出 0 |
| GitHub Actions 仍被账单阻断 | 已验证 | run `46477888572`（`bb13152c`）9 个 job 均 2–5 秒失败、0 step；check-run annotation：“recent account payments have failed or your spending limit needs to be increased” |
| 生产匿名面正常、登录后阻断 | 已验证 | 11-27 报告 §0/§11.5；`registration-context` 503，`apps/list` 404 `MODEL_NOT_ACTIVE`，`proposals/list` 403 `APPLICATION_POLICY_UNAVAILABLE` |
| 生产只有 6 个 engine 对象的 formal release，业务对象无正式版本 | 已验证 | `archive/model`：18 objects / 8 relations / 6 releases；11-27 报告 §11.2–11.3 |
| 生产证书 2026-12-02 21:21 CST 到期 | 报告快照；**实测已续期至 12-06 09:27 CST**（见 §0 更正） | `verification/prod-crosscheck-20261127/public/evidence/tls/leaf_summary.txt`；2026-12-02 01:15 实时 TLS 握手 |
| 当前是否已续期 / 当前生产是否仍无 active | 未验证 | 本轮未连生产；无新部署、无恢复写操作 |

### 1.2 P1 / 阻断项

| 编号 | 问题 | 本地状态 | 证据（commit / 测试 / 文档） | 生产状态 | 结论 |
| --- | --- | --- | --- | --- | --- |
| PROD-01 | 生产无 active 本体 head；五中心核心链路阻断，UI 无激活入口 | **未修（状态问题）** | 11-27 报告 §3.6、§11.5、§11.6；`registration-context` 503；`archive/model` 200 但 `working` 不是 active head；当前 main 有草稿版“发布版本”按钮（`OntologyWorkbenchEditor.tsx:279`），但没有“把已发布版本设为 active/恢复”的入口 | 已确认，仍在 | **必须走 B0 恢复**；优先内核命令（可审计），UI 可作为草稿版发布的备选；恢复入口列入平台补完 |
| P1-04 | 认证在 `workspaces` 行 `FOR UPDATE` 内做 Auth 网络往返，全站串行化 | **已修** `7da896c8` | `backend/src/identity/service.ts:56-61` 新增 `readOnly`；`readResolveContext` 普通 MVCC；`identity.test.ts:115` “concurrent resolutions do not serialize on the workspace lock”，断言 16 个 verify 同时在途 | 生产未做并发矩阵 | 代码已修，需部署 + 生产 32 并发验证 |
| P1-01 | 语义服务固定扫 1000 行，total/totalPages 口径错误，第 11 页 422，不标 truncated | **已修** `7da896c8`、`c33a3314` | `SEMANTIC_SCAN_LIMIT`、`semanticServicePage/Window`；`semantic-service-scan.test.ts`、`data-service-pagination.test.ts`；本轮 36/36 PASS；round7 #85 1200 行过滤实测通过 | 生产是否有 >1000 行语义来源未知 | 需生产用大来源复测；无数据则如实标「未触发」 |
| PROD-02 | 633 行库存 `avg` 422 `QUERY_DECIMAL_OVERFLOW` | **已修** `7da896c8` | `object-query.ts:49-61` 改为动态 scale + 舍入；`object-query-decimal.test.ts` 含 “inventory avg over large raw values returns an exact decimal instead of a 422 overflow”，本轮 36/36 PASS | 生产未复测 | 需生产 633 行 `avg` 复测 |
| LB-02 | published 查询优先用内部草稿模型，正式版本独有 release 4/4 422 | **已修** `7da896c8` | `kernelModel(..., 'published')` 只读 active published；`ontology-published-read.test.ts`、`object-query-published-kernel.test.ts`；本轮 36/36 PASS | 生产同代码，未复测 | 需部署后查 published 对象/数据服务 |
| P1-02 | 应用 pin 用整模型摘要，任意无关模型变更使提案/应用失效 | **已修** `7da896c8`、`081b2647` | `application/provider.ts:27-35,84-87` 改为 `definitionScope` 对象级闭包；`application-domain.test.ts` “object-scoped pins…” 本轮 PASS | 生产写路径未验 | 需生产 authoring 回归（改无关对象→提案仍可确认） |
| P1-03 | `proposals/list` 逐条 gate，一条过期整页 409 | **已修** `7da896c8` | `application/repository.ts:107,207` eligibility + `refreshRequired`；列表不再逐条 `gate`；`application-domain.test.ts` 覆盖应用域，**列表过期项的真库/浏览器回归未跑** | 生产写路径未验 | 需生产列表 + 过期项验证 |
| P1-05 | 40001/40P01/57014 被写成永久 failed receipt | **已修** `7da896c8` | `application/repository.ts:32,34,359-370` `retryableSqlState` + `ApplicationRetryableError`；不写 failed receipt | 生产未做故障注入 | 需真库/生产等价故障注入验证 |
| PUB-01 | 匿名 `auth/config` 回显管理员邮箱 | **已修** `7da896c8` | `identity/service.ts:80-87` 仅 `bootstrapRequired=true` 时返回邮箱；`identity-public-config.test.ts` | 生产未复测 | 部署后匿名断言 `bootstrapEmail` 不存在 |
| PROD-03 | `object-material`/`object-mrp-result` draft 422 `BOUND_VALUE_INVALID`，单值无效拖垮整对象 | **未修** | `backend/src/ontology/bound-data.ts:45` 仍对整批 `fail`；没有行级错误/partial | 已确认 | 不阻断 active 恢复；会阻断这两个对象的演示 |
| PROD-04 | 知识库“数据中心来源读取失败”，数据目录本身 200 | **未修/未定位** | `frontend/.../KnowledgeWorkspace.tsx:21` 仍统一报错；`data-center-sources.ts` 同时读 assets + datasets，任一失败即整体失败 | 生产稳定复现；本地未复现（round2 agent-c §4） | 需登录后复测，定位是 host 代理、account-match 还是 datasets 403 |
| PROD-05 | 执行策略 0 条，应用中心 403 `APPLICATION_POLICY_UNAVAILABLE` | **未修（状态/配置）** | 生产共享配置“暂无记录”；`apps/list` 404、`proposals/list` 403 | 已确认 | B0 后创建最小执行策略；否则应用中心仍不可用 |
| LB-03 | 首次登录触发个人容器冷启动，60s 超时、16 个 503 | **部分修** `bb13152c` | round12：303 到 `/auth/dev-login/starting` 进度页，轮询 `/personal-runtime`；真冷启动仍约 80s | 生产未验证 | 不阻断 demo 主线；首登前预热或先登录一次 |

### 1.3 P2 / 非阻断项（按「是否影响本次演示」排序）

| 编号 | 问题 | 本地状态 | 证据 | 演示影响 | 结论 |
| --- | --- | --- | --- | --- | --- |
| P2-HEALTH | `/health` 吞 Neo4j/镜像故障，固定 `ready:true`；发布验收只看这个 | **未修** | `ontology/repository.ts:56` 只 flush/ensure 并吞错；`app.ts` Health 固定 ready；`infra/tencent/verify.mjs:10-11` 只看 ready | **高**：发布成功但业务不可用 | 部署后必须显式查 `registration-context`，不能只看 `/health` |
| P2-EMPTY-AGG | 空集 min/max/avg 返回 `0` | **未修** | `object-query.ts:137-139` 仍 `decimal('0')` | 中：演示“无数据”会显示 0 | 演示前避开空集聚合，或列入 B4 |
| P2-SHARED-LOCK | 共享配置读也走 `NO KEY UPDATE`，读读串行 | **未修** | `shared/repository.ts:23-39` `load()` 仍复用写事务 | 低：并发演示可能卡 | 不阻断单用户 demo |
| P2-PUBLISH-AGAIN | 已发布版本再发布静默成功，不校验 active | **未修** | `platform-service.ts:64-74` `already:true`；kernel `publishModel` 对 published 直接返回 | **中高**：与 B0 空指针恢复直接相关（§1.4） | B0 不能依赖它；列为后续修复 |
| P2-ASSET-COMPLETE | 资产查询恒 `complete:true` | **未修** | `data/repository.ts:299,1266` | 中：截断样本当完整 | 演示前避免 saved-sample 资产 |
| P2-KNOWLEDGE | 知识检索不继承来源权限、不复查停用 | **未修** | `knowledge/repository.ts:91-97,111-150,218-224` | 低（单管理员 demo） | 安全项，B3/B4 |
| P2-DSH-BODY | DSH 内部写主体取自请求体，版本写无授权 | **未修** | `app.ts:267-272`；`DshConfigController` 在身份解析之外 | 低（需宿主 token） | 安全项，B3 |
| P2-OWN-SCOPE | `own` 记录范围授权永不生效 | **未修** | `shared/domain.ts:90-97`；`data/domain.ts:100-106` 只接受 `all` | 低（demo 用 all） | B4 |
| P2-INVOCATION-AUDIT | 未批准消费方 403 不写 invocation；replay 早于撤销检查 | **未修** | `data/repository.ts:1056-1061` | 低 | B4 |
| P2-OWNER | 数据服务 owner 只认 `created_by` | **未修** | `data/repository.ts:1128-1130` | 低 | B4 |
| P2-RETIRED-RUN | 来源停用后历史 run 不可读 | **未修** | `data/repository.ts:199-241` | 低 | B4 |
| PUB-02 | 全站缺 HSTS | **已修** `081b2647` | `integrations/dsh-workbench/src/security-headers.mjs`（`0fbdaf69` 还没有此文件） | 低（IP 直访） | 部署后复测响应头 |
| PUB-07 | 未认证 catch-all 统一 401，掩盖 404 | 未修 | 11-27 报告 §4.3 | 低 | B4 |
| PUB-12 | 证书 IP SAN、7 天有效、无 OCSP/HTTP2 | **运维风险** | 报告 §4.3；证书报告快照 12-02 21:21 CST 到期；**实测已续期至 12-06 09:27 CST** | **中**：12-06 前不受影响，之后仍需续期 | 演示前复查 12-06 续期结果 |

### 1.4 关键代码发现：空 active 指针不能直接 `activateModel`/`publishModel`

这是本方案与 fix-plan 原始描述最重要的偏差，必须先纠正，否则 B0 会卡住。

`backend/src/ontology-kernel/service.ts` 的实际语义：

- `activateModel`（`:84-95`）：先 `tx.getActiveModel(modelId)`，**没有 active 直接 `MODEL_NOT_ACTIVE`**。它只能做「已有 active → 切到另一个已发布版本」的指针移动，不能从空指针恢复。
- `publishModel`（`:79-83`）：如果目标 `previous.status==='published'`，直接返回 `already=true`，**不会调用 `setActiveModel`**；只有目标还是 `draft` 时才 `saveModel` + `setActiveModel`。
- `publishObjectRelease`（`:96+`）：同样要求 `getActiveModel` 存在。

因此三条路只有一条能走通：

| 现场 | 直接 `activateModel` | 直接 `publishModel` | 可行方案 |
| --- | --- | --- | --- |
| 有完整 **draft** 版本 | 不可用（无 active） | **可用**：publish 会置 active | 直接 publish |
| 只有完整 **published** 版本、active 为空 | 不可用（`MODEL_NOT_ACTIVE`） | 不可用（`already`，不动指针） | **克隆成新 draft → publish** |
| 只有 `archive/model` PG 快照 | 不可用 | 不可用 | 投影成 `ModelDefinition` → `saveModel` → `publishModel`；或 Neo4j 冷恢复 |

> 结论：B0 的主路径应是「**以最完整的模型版本为源，`saveModel` 写一个新版本号的 draft，再 `publishModel`**」。这不是绕过发布，而是产品命令的合法组合；不要直接改 Cypher active 指针，也不要把 `archive` 的 `working` 直接当 active。

## 2 恢复到「可演示」的最短路径

### 2.0 推荐顺序

```
D0 授权/证书/备份 → B0a active 恢复 → 五中心冒烟
D1 部署 bb13152c → 发布后冒烟 → P1 生产验证（并发/avg/published）
D2 23 端点 + 五中心只读回归 → 按演示范围决定 B0b/B0c
D3 缓冲 + 演示冻结
```

理由：

- B0a 是单点状态写，失败可停在「仍然没有 active」，不会把应用版本也搅进来。
- 部署会重启 API/网关、跑迁移检查、刷新静态资源；先恢复状态，部署后只需验证「代码没把状态弄坏」。
- 如果先部署，PROD-01 仍在，部署验收会再次看到五中心阻断，无法区分是代码回归还是状态未恢复。

### 2.1 A) 生产 active 本体恢复（B0a）

#### A1 前置与授权

需要用户明确授权的生产写操作：

1. 在内核 `saveModel` 一个新版本（draft）；
2. `publishModel` 该版本，移动 active 指针；
3. 如演示需要，创建最小执行策略（PROD-05）；
4. 如演示需要 published 业务对象，补对象 formal release（B0b）。

不需要的：直接改 Cypher、删除 archive、删除 volume、停 Neo4j（除非走 Tier A 冷备份）。

前置条件：

- 生产管理员会话：`admin@metaontoos.com`，账号 ID 参考 `1ed3a2d9-d93b-4689-8627-646a40b9ba54`（11-28 实测，可能不变）。**#91 管理员登录 401 仍未解**；如果用户不能登录，B0 无法执行。
- 同源执行环境：用户已登录的 Edge/Chrome 会话内，用 CDP 同源 `fetch` 调 `ontology-kernel-api`，避免把 Cookie/密码写入仓库或报告。
- 维护窗口：建议 2 小时（备份 30–60 分钟 + 恢复 20 分钟 + 验证 30 分钟）。低峰执行。
- 生产写授权：明确「允许 saveModel/publishModel/执行策略」；如果还要补对象 release，单独授权。

#### A2 备份（先备份，再写）

| 层级 | 内容 | 方式 | 是否必须 |
| --- | --- | --- | --- |
| Tier A（推荐） | PostgreSQL 全库 | `pg_dumpall` → `/srv/metaontoos/backups/pre-b0-<date>.sql`，校验文件大小/可读 | 必须 |
| Tier A | Neo4j 图数据 | 停 `ontology` 容器 → 复制 `metaontoos_ontology_data` 卷 → 启回；记录节点/关系计数 | 必须（Community 无在线备份） |
| Tier A | MinIO 原件 | `mc mirror` 桶到备份目录 + 清单 sha256 | 建议 |
| Tier A | 私密配置 | `shared/backend-config.json`、`infrastructure.env`、`ontology.env` 只读复制，0600 | 建议 |
| Tier B（无 shell 兜底） | 模型逻辑导出 | `GET /ontology-kernel-api/models` 列全部版本 → 逐个 `GET /models/{id}/versions/{v}` 存本地；`GET /ontology-api/archive/model`；`GET /shared-api/state` | 最低要求 |
| 记录 | 当前 active = null、`registration-context` 503 body、`release.json`、证书到期时间 | 截图/JSON | 必须 |

> 如果拿不到生产 shell，Tier A 做不了：B0 的回滚只能靠「再 publish/activate 另一个版本」，不能恢复卷。必须在方案里如实告知用户，不要假装有灾备。

#### A3 只读盘点（不改状态）

在用户会话内执行，或由运维用只读脚本执行：

```http
GET /metaontoos-platform/ontology-kernel-api/models?page=1&pageSize=50
GET /metaontoos-platform/ontology-kernel-api/models/active
GET /metaontoos-platform/ontology-kernel-api/models/<modelId>/versions/<version>
GET /metaontoos-platform/ontology-api/modeling/registration-context
GET /metaontoos-platform/ontology-api/archive/model
```

需要产出的一张表：

| modelId | version | status | active | workspaceActive | revision | digest | 对象数 | releases 数 | 备注 |
| --- | --- | --- | --- | --- | --- | --- | ---: | ---: | --- |

判定「最完整模型」的标准（按优先级）：

1. `modelId` = 工作区模型 ID（生产 `cloud-platform` 对应模型，`workspaceActive` 字段所在目录项）；
2. 中文业务对象齐全（material/warehouse/supplier/routing/MPS/生产工单/采购订单/采购订单行/库存/MRP 等）；
3. 6 个 engine 对象齐全；
4. `sections.source` 存在，且对象/关系/绑定/动作可被 `validateModel` 接受；
5. `status` 为 `draft` 或 `published` 均可，但优先选可发布且内容最全的。

#### A4 决策树

| 情况 | 操作 | 失败/回滚 |
| --- | --- | --- |
| 找到完整 **draft** 版本 S | `POST /commands` → `publishModel`，`expectedRevision=S.revision` | publish 校验失败 → active 不变；draft 保留 |
| 找到完整 **published** 版本 S，active 为空 | 读 S 的完整 definition → 改 `version` 为新版本号（如 `recovery-20261202`）→ `saveModel`（`expectedRevision:0`）→ `publishModel`（`expectedRevision=新 draft revision`） | save 失败无副作用；publish 失败 active 仍为空；新 draft 保留可复查 |
| 只有 `archive/model`（18 objects，无 sections） | 需要把 PG `OntologyModel` 投影为内核 `ModelDefinition`（`projectOntologyModel`）；这是**工程动作**，0.5–1 人日，不能在浏览器手写 | 投影/校验失败则不动；保留 archive |
| 连完整模型都没有 | 用 Neo4j 冷备份恢复到有 active 的时间点；或重建最小演示模型（不推荐） | 需停机 + 备份；没有备份则无法回滚 |

**不要做的事：**

- 不要直接 `activateModel`（空 active 必失败）。
- 不要对已 published 的版本重复 `publishModel` 期待它置 active（`already` 分支不会动指针）。
- 不要直接改 Neo4j/Cypher active 指针；不要把 `archive` 的 `working` 直接写进 active。
- 不要删除任何 draft/archive；失败后它们是最重要的现场。

#### A5 命令模板

读完整 definition（用于克隆）：

```http
GET /metaontoos-platform/ontology-kernel-api/models/<modelId>/versions/<version>
```

写新 draft（`saveModel`，body 上限 4 MiB，足够 18–41 对象模型）：

```http
POST /metaontoos-platform/ontology-kernel-api/commands
Content-Type: application/json
Origin: https://192.144.136.178
x-metaontoos-account-match: <accountId>

{
  "operationId": "<uuid-v4>",
  "expectedRevision": 0,
  "kind": "saveModel",
  "payload": {
    "modelId": "<workspace modelId>",
    "version": "recovery-20261202",
    "objectTypes": [ ... 原样克隆 ... ],
    "relationTypes": [ ... 原样克隆 ... ],
    "sections": { ... 原样克隆，保留 source/releases/snapshot ... }
  }
}
```

发布并置 active：

```json
{
  "operationId": "<uuid-v4>",
  "expectedRevision": <新 draft 的 revision>,
  "kind": "publishModel",
  "payload": {"modelId": "<workspace modelId>", "version": "recovery-20261202"}
}
```

回滚（已有 active 后）：

```json
{
  "operationId": "<uuid-v4>",
  "expectedRevision": <当前 active 记录的 revision>,
  "kind": "activateModel",
  "payload": {"modelId": "<workspace modelId>", "version": "<上一已发布版本>"}
}
```

注意：

- `operationId` 必须唯一；重复请求会按幂等返回旧 receipt。
- 响应 `state=unknown` 时**不要重发**；先 `GET /operations/<operationId>` 核对。
- `expectedRevision` 是 CAS 保护：saveModel 新版本用 0；publishModel 用 draft 当前 revision；activateModel 用**当前 active 记录**的 revision，不是目标版本。
- 命令经宿主网关 `/ontology-kernel-api`，不要直连 3104；网关会校验同源、会话、account-match。
- 克隆时若原 definition 带 `sections.snapshot`，把它改为新 draft 的 `{revision:1, updatedAt:<now>}`，避免版本条显示旧发布时间；`sections.source` 与 `sections.source.releases` 原样保留。

#### A6 校验（必须逐项留证）

| 检查 | 期望 | 证据 |
| --- | --- | --- |
| `registration-context` | 200；`modelId/version/digest` 与发布回执一致；`source=internal-draft` 或 `active-published` | JSON + 截图 |
| `models/active` | 返回刚发布的 `{modelId,version,digest}`；不是 null | JSON |
| `models` 目录 | 新版本 `status=published`、`activeInModel=true`、`workspaceActive=true` | JSON |
| 首页 | 不再出现“内核已发布的 active 本体模型暂不可用” | 截图 |
| 本体中心 | 不再出现“当前生效版本里还没有本体对象”；对象数 >0 | 截图 |
| 业务对象 | 至少 material/inventory/supplier/purchase-order 的 **draft** 查询 200、totalRows>0 | JSON |
| 数据服务 | `GET /data-api/services` 200（允许 `items:[]`）；不出现 `MODEL_HEAD_UNAVAILABLE` | JSON |
| 治理 | `GET /data-api/governance` 200；`coverage` 不应再是 `null`/`KERNEL_MODEL_READER_PENDING` | JSON |
| 应用中心 | `POST /application-api/apps/list` 200；不再 404 `MODEL_NOT_ACTIVE` | JSON |
| 执行策略 | `proposals/list` 200（允许空列表）；不再 403 `APPLICATION_POLICY_UNAVAILABLE` | JSON |
| `archive/model` | 仍可读；记录 active 与 archive 的 revision/对象数差异，解释“archive 是快照” | JSON |
| 23 端点 | 除已知业务空集外全 200；无 503 `MODEL_HEAD_UNAVAILABLE`、无 404 `MODEL_NOT_ACTIVE` | §2.3 矩阵 |

**验收口径：** B0a 的“完成”不是“首页不报错”，而是 `registration-context` 200 + `models/active` 有值 + 五中心不再显示“无生效模型”。`/health` 和发布 `verify.mjs` 都不检查 active head，不能作为验收证据。

#### A7 回滚

| 阶段 | 回滚动作 |
| --- | --- |
| `saveModel` 失败 | 无状态变化；新 draft 不存在或不可读；记录错误码即可 |
| `publishModel` 校验失败 | active 仍为空；新 draft 保留，修正后重试；不要删 |
| publish 成功但模型内容不满意 | `activateModel` 回上一已发布版本（现在 active 存在，命令可用）；`expectedRevision` 用当前 active 记录 revision |
| 没有上一已发布版本 | 只能激活另一个已知 published 版本（如 `verify502_qitao`，如果它仍 published），或恢复 Neo4j 冷备份；这是 Tier A 备份必须做的原因 |
| 部署后发现问题 | 先回应用（restricted `rollback`），不要回滚数据库；模型状态按上一行处理 |

#### A8 B0b：业务对象 formal release（按演示范围决定）

现状：`archive/model` 18 个对象，只有 6 个 engine 对象有 `publication:'formal'` release；业务对象没有正式版本。B0a 只能让整模型 active，**不会自动给业务对象补 release**。

影响：

- `mode=draft` 的业务对象查询可用；
- `mode=published` 的业务对象查询仍可能 422 `BOUND_SOURCE_UNAVAILABLE`；
- 应用中心 `AppPage` 等消费方若按 published 读，仍会 422；
- 数据服务的正式版本查询同样依赖 release。

如果演示主线只用 draft 查询/本体中心/数据目录，可**不做 B0b**；如果客户要看到“正式版本查询”，必须补。补法：

1. 以 active 为基线，构造只改目标对象的 source draft（不能一次改多个对象，否则 `OBJECT_SCOPE_VIOLATION`）；
2. `publishObjectRelease`，一次一个对象，版本从 `1.0` 起；
3. 每个对象发布后跑 `mode=published` 查询，确认 totalRows 与 draft 一致；
4. 18 个对象不建议一次全补，先补演示用的 3–5 个（material/inventory/supplier/purchase-order）。

风险：`publishObjectRelease` 要求 source 与 active 的目标对象**确实有变化**（`NO_OBJECT_CHANGES`）；如果对象内容完全相同，无法创建“初始正式版本”。这是产品缺口，不要在演示前临时改业务语义来绕过。若必须补，需 Prism 确认哪些对象有真实变更可发布。

#### A9 B0c：执行策略初始化（PROD-05）

- 在共享配置创建最小执行策略，覆盖当前工作区/平台管理员动作；
- 验收：`proposals/list` 200（允许空），应用中心不再 403 `APPLICATION_POLICY_UNAVAILABLE`；
- 这是生产配置写，不是代码；需要用户授权。预计 0.25 人日。

### 2.2 B) 当前 main 部署到腾讯云

#### B1 目标与差异

- 目标：`bb13152c597e9418e088c2f5dc58057bd7724aa1`（`origin/main`，与本地 HEAD 一致）。
- 相对生产 `0fbdaf69`：18 个提交，21 个 backend 源文件、12 个工作台前端文件、15 个宿主文件、34 个测试文件；主要是 round2 的 P1 修复、round5–12 的 UI/宿主修复。
- **无数据库迁移差异**：49 个迁移，最新 0046，且 0046 是 `0fbdaf69` 的祖先；本次发布不应新增 schema 变更。这是降低风险的关键事实。
- 发布包会包含历史验收截图：tracked 约 272.5 MB / 4,487 文件；压缩包预计 180–220 MB（历史 166–180 MB，上传约 31 秒）。

#### B2 前置条件

| 条件 | 现状 | 处理 |
| --- | --- | --- |
| main 与 origin/main 一致 | 已满足（`bb13152c`） | 冻结，窗口内不再提交 |
| 同 SHA CI 成功 | **不满足**：Actions 账单阻断，9 job 0-step | 路径 1 恢复账单；路径 2 用户授权走受限通道 |
| `TENCENT_DEPLOY_ENABLED=true` | 未知（workflow 变量） | 路径 1 需要；路径 2 不需要 |
| 受限 SSH 通道 | 历史可用：`~/.ssh/id_ed25519` + `.local/tencent-known-hosts` → `metaontoos-ci@192.144.136.178`；`.local/deploy-release.py` 在 | 窗口内先用 `status <已发布 SHA>` 做连通性校验；不要用 `release` 试探 |
| 生产管理员登录 | **#91 未解**；用户 11-28 曾成功登录 | 用户先在 Edge 登录；若 401，走密码重置（需 shell/service_role，安全审批） |
| 磁盘/备份 | 未知 | 发布前查 `/srv/metaontoos` 空间；release.sh 会 `pg_dumpall` |
| 证书 | 2026-12-02 21:21 CST 到期 | 发布前确认 ACME 续期；过期会直接导致 HTTPS 验收失败 |

#### B3 路径 1：正常 CI + Tencent Deploy（首选）

1. 恢复 GitHub Actions 账单/额度；
2. 对 `bb13152c` 重跑 CI（`gh run rerun 46477888572`，或对 `ci.yml` 手动 dispatch main）；要求 9 个 job 全绿；
3. 设置仓库变量 `TENCENT_DEPLOY_ENABLED=true`；
4. `gh workflow run tencent-deploy.yml -f operation=deploy`；
5. 工作流会：`ci_gate.py` 核对当前 main + 最新同 SHA 成功 CI → `bundle.py` 只打包已提交对象 → `ci_client.py` 走受限控制器 → 服务器 `release.sh`；
6. 结束后把 `TENCENT_DEPLOY_ENABLED` 设回 `false`。

优点：有 CI 证据、有 workflow 审计；缺点：依赖账单恢复，时间不可控。

#### B4 路径 2：受限通道（CI 仍阻断时的唯一可行路径）

需要用户**明确书面授权绕过 CI 门禁**。历史上 2026-11-03/06 已用过同一路径，风险由用户承担。

```powershell
# 1) 确认目标 SHA 与 main 一致
git rev-parse HEAD
git rev-parse origin/main

# 2) 构建只含已提交对象的发布包
python infra/tencent/bundle.py --sha bb13152c597e9418e088c2f5dc58057bd7724aa1 `
  --output .local/metaontoos-source-bb13152c.tar.gz

# 3) 记录 sha256 与大小
Get-FileHash .local/metaontoos-source-bb13152c.tar.gz -Algorithm SHA256

# 4) 走受限控制器上传并轮询
python .local/deploy-release.py bb13152c597e9418e088c2f5dc58057bd7724aa1 `
  .local/metaontoos-source-bb13152c.tar.gz
```

控制器会校验：完整 SHA、bundle sha256、git archive revision、路径/大小/类型、发布台账/互斥锁；发布后跑 `verify.mjs`。回执写入 `.local/deploy-receipt-bb13152c.json`，成功应为：

```json
{"status":"success","requested_revision":"bb13152c...","revision":"bb13152c...","previous_revision":"0fbdaf69..."}
```

注意：

- 上传结果未知时**只能查 `status`，不能重发**；重复提交可能被台账/锁拒绝，且可能造成不可预期。
- 失败后按控制器指引处理，不盲目重发。
- 该路径不产生 GitHub CI 证据；发布报告必须如实写“按用户授权绕过 CI”。

#### B5 服务器发布步骤与迁移

`release.sh` 的既有顺序（runbook §2）：

1. `cloud_config.py --ensure-storage` / `--ensure-embedding`（有私密输入才写）；
2. 启动 db/auth/storage，建桶并做一次写入/读回；
3. `pg_dumpall` 备份到 `/srv/metaontoos/backups/pre-<sha>.sql`；
4. 两阶段迁移：本次无新迁移，理论上仅校验 manifest/摘要；若出现未登记迁移，停止并排查，不要强行发布；
5. `ensure:knowledge-ann`（未配置嵌入时明确跳过）；
6. 启动 Neo4j，切换 `current`，重启 API/网关；
7. `verify.mjs`：官网/账号配置/匿名拒绝/跨域拒绝/应用角色/RLS/事务写入读回/数据与语义存储门禁；
8. 写 `state/current-release.json` 与 `/_metaontoos/release.json`。

**本次迁移风险：低。** 没有 `0fbdaf69..HEAD` 的迁移变更，数据库 schema 不前移；应用回滚不需要回滚数据库。但发布脚本仍会做 `pg_dumpall`，磁盘空间要够。

#### B6 发布后验证（公网）

```bash
curl -k -s https://192.144.136.178/_metaontoos/release.json
# 期望 revision = bb13152c597e9418e088c2f5dc58057bd7724aa1

curl -k -s -o /dev/null -w '%{http_code}\n' https://192.144.136.178/
curl -k -s -o /dev/null -w '%{http_code}\n' https://192.144.136.178/login
curl -k -s -o /dev/null -w '%{http_code}\n' https://192.144.136.178/website/
curl -k -s -o /dev/null -w '%{http_code}\n' https://192.144.136.178/workbench
# 期望 200 / 200 / 200 / 401（未登录拒绝）
```

然后登录，按 §2.3 跑 23 端点 + 五中心。**不要只用 `/health` 判成功**：`/health` 固定 ready，`verify.mjs` 也不查 `registration-context`；必须显式查 active head。

#### B7 登录凭据

- 管理员：`admin@metaontoos.com`；密码不在仓库、不在本报告。生产登录 #91 仍未解，团队没有可用密码。
- 推荐：用户本人在 Edge 登录，操作者通过 CDP 同源 `fetch` 接管会话；不读取、不记录密码/Cookie。
- 如果登录 401：
  1. 先确认是密码错误、账号被锁、还是 Supabase Auth 故障（看 `metaontoos-auth` 容器与 `/auth/v1/health`）；
  2. 如确需重置，走 Supabase admin/service_role（`shared/backend-config.json`，需 shell），这属于高敏生产写，需安全审批并由用户确认；
  3. 不要在群里/文档里传密码，不要用 `devLogin` 当生产后门。

#### B8 回滚

| 层 | 动作 | 说明 |
| --- | --- | --- |
| 应用 | restricted `rollback` 或 `gh workflow run tencent-deploy.yml -f operation=rollback` | 恢复 `previous` 应用；保留数据库；再次验证 |
| 数据库 | 不自动回滚 | 本次无新迁移，通常不需要；如遇异常，按 `pre-<sha>.sql` 评估还原 |
| 模型 active | `activateModel` 回上一版本 | 部署回滚不会回滚模型状态；B0 与部署要分开记录 |
| 静态/证书 | 回滚不处理证书 | 证书到期是独立运维项 |

### 2.3 C) 部署后只读回归矩阵

#### C1 23 个端点（与 11-28 基线逐条对照）

| # | 分组 | 端点 | 11-28 基线 | 部署后期望 |
| ---: | --- | --- | --- | --- |
| 1 | 本体 | `GET /metaontoos-platform/ontology-api/modeling/registration-context` | 503 `MODEL_HEAD_UNAVAILABLE` | **200**，modelId/version/digest 与 active 一致 |
| 2 | 本体 | `GET /ontology-api/drafts` | 200，10 条 | 200；允许空/历史草稿 |
| 3 | 本体 | `GET /ontology-api/archive/model` | 200，18 objects / 6 releases | 200；记录与 active 的差异 |
| 4 | 集成 | `GET /data-api/integration/connectors` | 200 | 200 |
| 5 | 集成 | `GET /data-api/integration/sources` | 200，空 | 200；允许空 |
| 6 | 集成 | `GET /data-api/integration/datasets` | 200，空 | 200；允许空 |
| 7 | 集成 | `GET /data-api/integration/runs?page=1&pageSize=10` | 200，空 | 200；允许空 |
| 8 | 数据 | `GET /data-api/assets?page=1&pageSize=10` | 200，74 份/27,220 条 | 200；计数不下降 |
| 9 | 数据 | `GET /data-api/operations?limit=10` | 200，空 | 200；允许空 |
| 10 | 治理 | `GET /data-api/governance?staleAfterHours=24` | 200，`coverage:null` / `KERNEL_MODEL_READER_PENDING` | **200，coverage 非 null**（或明确原因不是 model reader pending） |
| 11 | 运行 | `GET /data-api/service-calls?limit=10` | 200，1 条 | 200；允许空 |
| 12 | 服务 | `GET /data-api/services` | 200，空 | 200；允许 `items:[]` |
| 13 | 度量 | `GET /data-api/metrics` | 200，空 | 200；允许空 |
| 14 | 运算 | `GET /data-api/compute/definitions` | 200，空 | 200；允许空 |
| 15 | 运算 | `GET /data-api/compute/runs` | 200，空 | 200；允许空 |
| 16 | 通知 | `GET /data-api/notifications?limit=10` | 200，空 | 200；允许空 |
| 17 | 事件 | `GET /data-api/integration/events?limit=10` | 200，空 | 200；允许空 |
| 18 | 调度 | `GET /data-api/integration/schedules` | 200，空 | 200；允许空 |
| 19 | 变更 | `GET /data-api/metadata-changes/proposals?limit=10` | 200，空 | 200；允许空 |
| 20 | 变更 | `GET /data-api/metadata-changes/log?limit=10` | 200，空 | 200；允许空 |
| 21 | 变更 | `GET /data-api/metadata-changes/projects?limit=10` | 200，空 | 200；允许空 |
| 22 | 知识 | `GET /knowledge-api/documents?page=1&pageSize=10` | 200，空 | 200；允许空 |
| 23 | 共享 | `GET /shared-api/history` | 200，revision 7 | 200；revision 不倒退 |

> 除第 1 行外，表中路径省略了 `/metaontoos-platform` 前缀；实际调用均为 `/metaontoos-platform/...`。

补充（不计入 23，但必须跑）：

| 端点 | 期望 |
| --- | --- |
| `GET /auth/session` | 200，账号/能力正确 |
| `GET /auth/config`（匿名） | 200，**不出现 `admin@metaontoos.com`**（PUB-01） |
| `POST /application-api/apps/list` | **200**（不再 404 `MODEL_NOT_ACTIVE`） |
| `POST /application-api/proposals/list` | **200**（需 B0c 执行策略；允许空列表，不再 403 `APPLICATION_POLICY_UNAVAILABLE`） |
| `POST /application-api/capability` | 200；不再 `MODEL_NOT_ACTIVE` |
| `GET /ontology-kernel-api/models/active` | 200，非 null |
| 32 并发 `GET /data-api/services`、`GET /shared-api/state` | 无 503/57014；p95 不随并发线性增长（P1-04） |
| 库存 633 行 `avg` | 200，与 `sum/count` 一致（PROD-02） |
| 有 >1000 行语义来源时翻页 | total/loaded/truncated 一致，第 11 页 422 `SEMANTIC_SCAN_LIMIT` 而非空页（P1-01） |
| published 数据服务/对象 | 能读则 200；不能读必须记录 `BOUND_SOURCE_UNAVAILABLE` 与缺 release 的对象清单（LB-02/B0b） |

#### C2 五中心 UI

| 中心 | 关键路径 | 通过标准 | 失败即阻断 |
| --- | --- | --- | --- |
| 首页 | `/workbench` | 不出现“active 本体模型暂不可用”；模型加载 | 是 |
| 本体中心 | 本体列表 → 工作台 | 不再“当前生效版本里还没有本体对象”；对象/属性/关系/动作/规则/绑定/版本可见；版本条显示 active | 是 |
| 数据中心 | 目录/接入/治理/运行/服务 | 74 份资产/27,220 条记录；治理 coverage 非 null；服务页不再“无生效本体” | 是 |
| 业务对象 | 数据中心 →“业务对象” | 至少 4 个业务对象 draft 查询有行；分页/空态/截断标注正常 | 是 |
| 应用中心 | 提案/应用编排 | 不再“本体中心尚无已发布并激活的模型”；`apps/list` 200；`proposals/list` 200（B0c 后） | 是 |
| 共享配置 | 成员/执行策略/凭据 | 成员正常；执行策略有记录；`proposals` 不再 403 | 是（应用中心依赖） |
| AI 中心 | 知识库 | 来源下拉非空（有资产时）；不再笼统“数据中心来源读取失败”，失败要有 HTTP 码/traceId | 否（P2） |
| DSH 宿主 | 登录/工作台/API | 登录 303、`/workbench` 200、业务 API 需 account-match；伪造头 409/422 | 是 |

#### C3 对象查询矩阵（12 组）

沿用 11-28 基线，部署后逐条对照：

| 对象 | 模式 | 11-28 | 部署后期望 |
| --- | --- | --- | --- |
| `object-mps-plan-line` | draft | 200 / 15 | 200，行数不降 |
| `object-inventory` | draft | 200 / 633 | 200 / 633；avg 200 |
| `object-supplier` | draft | 200 / 29 | 200 |
| `object-purchase-order` | draft | 200 / 70 | 200 |
| `object-production-order` | draft | 200 / 8 | 200 |
| `object-material` | draft | 422 `BOUND_VALUE_INVALID` | 仍 422 可接受（PROD-03 未修），记录字段级原因；不要当部署回归 |
| `object-mrp-result` | draft | 422 `BOUND_VALUE_INVALID` | 同上 |
| `object-material` | published 1.0/1.1/v1.1/no version | 422 `BOUND_SOURCE_UNAVAILABLE` | 若 B0b 未做，仍 422；若做了，200 |
| 6 个 engine 对象 | published 1.0.0 | 200 / 2,3,9,1,3,5 行 | 200，行数不降 |

#### C4 回归判定

- **PASS**：23/23 无 503 `MODEL_HEAD_UNAVAILABLE`、无 404 `MODEL_NOT_ACTIVE`；五中心无“无生效模型”；B0c 后 proposals 200；无 5xx。
- **允许的空集**：sources/datasets/runs/operations/services/metrics/compute/notifications/events/schedules/metadata-changes/knowledge 可以是空列表，但 HTTP 必须 200 且不能是“模型未激活”导致的空。
- **明确不通过**：任何 `MODEL_HEAD_UNAVAILABLE`、`MODEL_NOT_ACTIVE`、`APPLICATION_POLICY_UNAVAILABLE`（B0c 后）、`KERNEL_MODEL_READER_PENDING`（B0a 后）。
- 每次回归保存：请求/响应 JSON、UI 截图、`release.json`、`models/active`、`registration-context`、时间戳、操作者。

## 3 风险与依赖

| # | 风险/依赖 | 影响 | 缓解 | 需要谁拍板 |
| ---: | --- | --- | --- | --- |
| 1 | **证书 2026-12-02 21:21 CST 到期**；ACME 是否续期未验证 | 到期后全站 HTTPS 不可用，演示直接失败 | 立即用公网 TLS 检查/服务器 ACME 日志确认；过期前重签并重跑 `install_runtime.py`；预留回滚 | 用户/运维 |
| 2 | **生产写授权**：saveModel/publishModel/执行策略/对象 release | 未授权不能恢复 active | 一次性书面授权 + 维护窗口；按 §2.1 清单逐项执行 | 用户 |
| 3 | **生产管理员登录 #91** | 没有会话，B0 和回归都做不了 | 用户本人登录；401 时排查 Auth/密码，重置需安全审批 | 用户/Cipher |
| 4 | **CI 账单阻断** | 正常 deploy workflow 无法放行；只能绕过 CI | 恢复账单后重跑；否则用户授权受限通道，报告中如实标注“无 CI 证据” | 用户 |
| 5 | **Neo4j 无在线备份** | B0 失败可能无法恢复图状态 | Tier A 冷拷贝（需停写/停机）；Tier B 至少逻辑导出全部模型版本 | 用户/运维 |
| 6 | **生产 shell 通道** | 备份、ACME、密码重置都需要；受限控制器只有 release/status/rollback | 维护窗口提供 SSH/腾讯云控制台；或明确接受 Tier B 降级 | 用户/运维 |
| 7 | **数据库迁移不可回退** | 应用回滚不会回退 schema | 本次无新迁移，风险低；仍保留 `pre-<sha>.sql`；不执行 `down -v`/prune | 用户 |
| 8 | **发布验收盲区**：`/health` + `verify.mjs` 不查 active head | 发布“成功”但业务仍不可用 | 发布后强制查 `registration-context` + `models/active` + 五中心 | Atlas/Sentinel |
| 9 | **当前 main 只有草稿版“发布版本”，没有已发布版本的激活/恢复入口** | 空 active 下客户无法自助恢复；B0 主要靠运维执行 | B0 优先运维命令（可审计）；若盘点发现完整 draft，也可用 UI“发布版本”；平台补完阶段加“版本/激活/状态条”（0.5–1 人日） | Prism/Atlas |
| 10 | **业务对象无 formal release** | published 查询/应用仍 422 | 演示限定 draft；或 B0b 补 3–5 个对象；不要临时改语义绕过 | Prism/用户 |
| 11 | **PROD-03/04/05、P2 未修** | 个别页面/对象演示翻车 | 演示脚本避开；或排 B2/B3；PROD-05 在 B0c 解决 | Prism |
| 12 | **生产网络可达性** | 本地到生产曾超时（round2 agent-c） | 用用户浏览器会话；必要时用腾讯云控制台/堡垒机；不要假设本地直连 | 运维 |
| 13 | **发布包 272MB / 磁盘** | 上传/解包/备份占空间 | 发布前查 `/srv/metaontoos` 空间；清理旧 release 需单独审批（不要 prune） | 运维 |

## 4 工作量估算与建议顺序

### 4.1 估算

| 阶段 | 内容 | 估算 | 依赖 | 是否阻断演示 |
| --- | --- | ---: | --- | --- |
| P0 准备 | 证书确认、生产登录、备份通道、维护窗口、写授权 | 0.5 人日 + 等待 | 用户/运维 | 是 |
| B0a | active 恢复（盘点→克隆 draft→publish→校验） | 0.5 人日（窗口 2h） | 管理员会话、Tier A/B 备份 | 是 |
| B0c | 最小执行策略 | 0.25 人日 | B0a | 应用中心演示则必须 |
| B0b | 业务对象 formal release（3–5 个） | 1–2 人日 | B0a、Prism 确认对象 | 仅 published 演示需要 |
| 部署 | bundle + 受限通道/CI + 发布 + 冒烟 | 0.5 人日（窗口 1–2h） | CI 或用户授权、登录 | 是 |
| 回归 | 23 端点 + 五中心 + 12 对象查询 | 0.5 人日 | 部署、登录 | 是 |
| P1 生产验证 | 32 并发、633 avg、>1000 分页、published 查询、authoring | 1 人日 | 部署、测试数据 | 是（至少并发/avg） |
| 其余 P2 | PROD-03/04、P2-HEALTH/EMPTY-AGG 等 | 2–4 人日 | 排期 | 否（按演示范围） |

**关键路径：**

- 只做「B0a + 部署 + 23 端点/五中心回归」：**1.5–2 个工作日**（备份/登录/证书顺利的话）。
- 加「B0c + P1 生产验证」：**2.5–3 个工作日**。
- 再加「B0b + PROD-03/04」：**4–5 个工作日**。
- 以上不含演示样例数据制作与演示脚本（Prism 线）。

### 4.2 建议顺序（按阻断程度）

1. **P0（今天，1–2 小时）**：确认证书续期；用户登录生产；确认维护窗口/写授权；确认 Tier A 或 Tier B 备份通道。
2. **P1（D0）**：B0a active 恢复 + 五中心冒烟；失败则停在原状态，先排查。
3. **P1（D1）**：部署 `bb13152c`；发布后显式查 `registration-context`/`models/active`；再跑 23 端点。
4. **P1（D1–D2）**：P1 生产验证（32 并发、633 avg、published、authoring）；任何一项失败，按缺陷台账登记并决定是否阻塞演示。
5. **P2（D2）**：B0c 执行策略；按 Prism 演示脚本决定 B0b 对象 release。
6. **P3（D3）**：缓冲、演示冻结、证据归档；剩余 P2 排到演示后。

**不建议的顺序：**

- 先部署再恢复：会把代码回归与状态问题混在一起。
- 先补对象 release 再恢复 active：`publishObjectRelease` 本身要求 active。
- 用 `activateModel` 直接恢复空指针：必然 `MODEL_NOT_ACTIVE`。
- 用 `publishModel` 对已发布版本“再发布一次”来置 active：`already` 分支不会动指针。

## 5 附：证据索引与边界

### 5.1 证据索引

- 生产交叉验收：`verification/prod-crosscheck-20261127/report.md`、`fix-plan.md`、`findings.json`
- 生产登录后矩阵：`verification/prod-crosscheck-20261127/production-session/read-matrix.json`（23 端点）、`object-query.json`、`application-read.json`、`archive-model.json`、`ui-*.png`
- 本地修复：commit `7da896c8`（round2 P1 批量）、`081b2647`（round4 残余/P1-02 闭包/HSTS）、`c33a3314`（语义全量扫描）、`bb13152c`（首登进度页）
- 本轮验证：backend `tsc --noEmit` 退出 0；`node scripts/quality-gate.mjs` 28/28 PASS；`object-query-decimal` + `semantic-service-scan` + `data-service-pagination` + `ontology-published-read` + `application-domain` 共 36/36 PASS
- CI 失败：GitHub Actions run `46477888572`，check-run annotation 明示账单/额度；9 job 0-step
- 部署通道：`infra/tencent/README.md`、`docs/operations/2026-11-02-production-runbook.md`、`docs/verification/2026-11-06-tencent-production-deploy.md`、`.local/deploy-release.py`（私有）
- 证书：`verification/prod-crosscheck-20261127/public/evidence/tls/leaf_summary.txt`（`notAfter=Dec 2 13:21:33 2026 GMT`）

### 5.2 未验证边界

- 生产当前是否仍无 active（本轮未连生产；按“无新部署/无恢复写”推断仍无）。
- 生产 Neo4j 中是否存在完整 published/draft 版本（只读盘点后才能确定，§2.1-A3）。
- 生产当前证书是否已续期、ACME 是否正常。
- 生产管理员登录 #91 的真实原因（密码/账号/Auth 服务）。
- 生产 32 并发、633 行 avg、>1000 行语义来源、published 业务对象查询（部署后验证）。
- 生产 shell/备份通道是否可用（历史只有受限控制器；Tier A 需另行确认）。
- 生产写路径（saveModel/publishModel/publishObjectRelease/执行策略）是否与本地等价；B0 本身就是第一次生产验证。

### 5.3 本方案不包含

- 不改代码、不加“已发布版本激活/恢复”UI、不修 PROD-03/04/P2（这些列入平台补完/后续批次）。
- 不做演示样例数据、不做演示脚本（Prism 线）。
- 不执行生产写；B0/部署都需要用户授权后在维护窗口执行。
- 不承诺「一次成功」；B0a 与部署都设计了失败停机/回滚点，失败时保留现场。
