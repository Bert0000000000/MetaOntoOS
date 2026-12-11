# 本体全生命周期验收与修复 · 交付记录

日期：2026-12-11。基线：`a52a16c9`（ADR 0024 对象类型独立版本化）。本记录只写本轮实际改动、实测证据与边界。

## 1 结论

本机固定实例 `http://127.0.0.1:3103` 上完成：

1. 真实 `dev-login` 登录、工作台五个中心加载；
2. 单个创建本体（新对象类型）→ 保存草稿 → 发布校验 → 发布 → 按类型读回；
3. 文件上传 → 解析 → AI 分析 → 候选 → 用候选创建并发布对象类型；
4. 平台 Agent 框架真实会话：`metaontoos_list_object_types`、`metaontoos_object_instances`、`metaontoos_object_query`、`metaontoos_object_chart` 全部调用成功；
5. 消息内柱状图渲染实体数据（8 项 TopN）、来源类型版本、扫描覆盖度、实体详情入口。

**补充（2026-12-11 第二轮）：** 识别候选的“采纳并关联已有对象（link-existing）”已按对象类型打通：登记上下文支持 `typeId`，文件来源写入类型 `auto-reg-*` 草稿，link-existing 采纳追加绑定，采纳草稿可显式提升为用户版本并发布。详见 §9。

## 2 代码改动

### 2.1 内核与识别

- `backend/src/ontology/write-model-channel.ts`、`repository.ts`、`ontology-kernel/internal-model-writer.ts`：内部通道/目录扫描从 200 提高到 20000，并按 `pagination.total` 翻页；目录超限显式报错，不静默截断。`GET /api/ontology/recognition/tasks` 从 503 恢复 200。
- `repository.enqueueCurrentModel`：PG 工作台快照为空时记录 `KERNEL_MIRROR_SKIPPED_EMPTY` 并跳过，不再每轮 `EMPTY_MODEL` ERROR。
- `internal-model-writer.ts`：去掉 `workspaceId===modelId`，按 workspace 内的 modelId 解析 head/active/draft；类型 id（`ot-*`）可读写。
- `recognition/kernel-first-adoption.ts`：采纳目标改为 `payload.modelId` 的对象类型；保留 active/revision/head/CAS 校验。
- 采纳通道缺省改为 `kernel-first`；legacy 需显式选择。

### 2.2 类型目录与活动指针

- `ontology-kernel/platform-service.ts`：目录条目新增可选 `objectTypeId/objectTypeName`；`activeModel(identity,typeId?)` 直接读该类型的 active 指针。
- `ontology-kernel/controller.ts`：`GET /api/ontology/kernel/models/active` 接受可选 `typeId`，拒绝混合身份与非法 id。
- 宿主 `semantic-api-host.mjs` 与图表工具不再为每个活动版本扫描 13 页目录；`/models/active?typeId=` 一次请求完成。`ot-ret-0052`、`ot-tel-0247`（第 11/13 页）由 404 恢复 200。
- 前端目录契约 `model-contract-validation.ts` 接受新增可选字段；`ontology-kernel.ts` 同步类型。
- 首页轨道在无工作区整库模型时回退到第一个 active 对象类型，不再显示“active 本体模型暂不可用”。

### 2.3 Agent 工具与图表

- `metaontoos-chart-host.mjs`：type-first 类型解析；新增 `metaontoos_list_object_types`、`metaontoos_object_chart`；`metaontoos_object_instances` 参数语义改为对象类型 ID；旧 `ontology_chart/path` 在无工作区模型时给可行动文案，不再说“请先发布模型”。
- `metaontoos-object-query-host.mjs`：从旧 PG release 面迁移到语义表 `/api/data/semantic/table`，精确十进制过滤/聚合，最多扫描 5000 行，完整度显式。
- 新增 `GET /api/data/semantic/table`（类型必填、limit 1–1000、offset、2 MiB 上限）；类型模型跨版本读。
- 图表契约 `agent-chart.mjs` 新增 `source.kind='object-type'` 与 `target.kind='object-instance'`；`metaontoos-charts.tsx` 显示类型版本、覆盖度、样本警告与实体/类别表格；抽屉按类型读 active 定义与实体详情。
- `metaontoos-agent.json` 增加新工具与 type-first 指令；识别面板增加目标对象类型选择器。

### 2.4 单个创建本体

- 新增 `type-model.ts` 与 `session.createType()`：落地页“新建 / 编辑本体”弹窗填写本体标识/名称，直接创建单对象类型草稿（`objectTypes[0].id===modelId`）。
- 保存守卫：新模型多对象时阻断；单对象 id 不一致时安全重写对象引用。
- “批次标识”等 ADR 0024 禁用词清理为“版本标识/本体标识”。

## 3 验证矩阵（2026-12-11）

| 验证 | 结果 | 证据 |
| --- | --- | --- |
| 后端类型化内核平台套件 | 130/130 | `npm run test:ontology-kernel-platform --prefix backend` |
| 后端镜像读取（含空快照跳过） | 6/6 | `backend/tests/ontology-mirror-read.test.ts` |
| 前端工作台全量 | 809/809 | `node --test frontend/packages/workbench/tests/*.test.mjs` |
| 宿主图表/查询/目录/契约 | 28/28、23/23、33/34（唯一失败为既有 256 KiB ECONNRESET）、47/47 | `integrations/dsh-workbench/test/*` |
| 合并质量门禁 | 29/29（REL-03 已随本文更新） | `node scripts/quality-gate.mjs` |
| 后端类型检查 | 0 error | `npm run typecheck --prefix backend` |
| 前端/宿主类型检查 | 0 error | 对应 `typecheck` |
| 真实浏览器生命周期 | 10/10 | `verification/lifecycle-20261211/evidence/ui-lifecycle-*.json`，截图 `screens/` |
| 真实 Agent 实体图表 | 1 图表、8 点、100/100 覆盖 | `verification/lifecycle-20261211/evidence/agent-chart-round2.json` |
| 真实 Agent 实例+明细查询 | matchingCount=100、complete=true | `verification/lifecycle-20261211/evidence/agent-query-round2.json` |
| 文件上传/解析/分析 | 200，1 个对象候选、3 属性 | 任务 `67492052-3a7d-4217-8b94-bcde00bbf01a` |
| 文件候选创建本体并发布 | `ot-file-c8dd1453` 1.0 published | `.local/lifecycle-recon/file-to-type.mjs` 输出 |
| 单个创建 API 与读回 | `ot-acpt-*` published，active/objects 200 | `create-type.mjs` 输出 |
| UI 创建/发布类型 | `ot-ui-*` 1.0 published | `screens/08-published.png` 等 |

## 4 实测路径

- 登录：`GET /metaontoos-platform/auth/dev-login` → 303 + `metaontoos_session`；业务调用带 `X-MetaOntoOS-Account-Match`。
- 发布：`saveModel(expectedRevision:0)` → `check` → `publishModel(expectedRevision:草稿 revision)` → `/models/active?typeId=` 200。
- Agent：`session/create(agentPreset=metaontoos)` → `POST /metaontoos-platform/recognition-session {sessionId}` 绑定账号 → `session/prompt` → `session/page` 读取 `tool/result` 中的 `metaontoosChart`。
- 图表：`source.kind=object-type`、`typeVersion=1.1`、`revision=2`、`totalRows=scannedRows=100`、`complete=true`、8 个 `object-instance` 目标。
- 文件：上传 `backend/tests/fixtures/recognition-equipment.xlsx` → 任务 `parsed` → `analyze` 200（`server-analyzer`）→ 候选“设备”3 属性；用候选创建 `ot-file-c8dd1453` 并发布。

修复过程中还发现并处理：本地 Supabase Storage 的 `originals` 桶缺失导致上传 `OBJECT_STORE_GET_FAILED 400`；已在本地创建该桶（非仓库变更）。

## 5 质量与稳定性

- 宿主唯一失败 `kernel command envelope keeps 256 KiB…` 在基线 `a52a16c9` 同样以 Node 26 复现 `ECONNRESET`，属既有环境问题，不是本轮回归。
- 后台测试并发运行时，`semantic-api-host` 的丢失回执用例偶发 flake；单独运行通过。
- 目录/active 直读后，Agent 工具不再因 13 页扫描触发语义限流。

## 6 边界与后续

1. **文件采纳（link-existing）已打通（2026-12-11 第二轮）**：登记上下文支持 `typeId`；登记写入类型 `auto-reg-*` 草稿；link-existing 采纳追加到同一草稿；面板提供“登记当前文件来源”和“发布采纳结果为新版本”。实测 `ot-link-202612110115` 从 1.0 发布到 1.1，来源 1、绑定 1、映射 3。详见 §9。数据行物化仍由后续数据映射运行完成，本轮不宣称实例已物化。
2. `metaontoos_object_instances` 的 `bindings` 对迁移类型为空（来源在实例 source 中）；Agent 已按实例来源如实说明。后续可把实例来源汇总进 bindings。
3. 首页回退展示“第一个 active 类型”的结构，不是整库聚合；类型选择器仍是后续工作。
4. 生产嵌入模型未配置、Neo4j 冷备份、对象存储单机卷等既有生产边界不变。

## 7 回滚

代码回滚到 `a52a16c9`；数据侧本轮新增的 `ot-acpt-*`、`ot-ui-*`、`ot-file-*` 为验收类型，可按 modelId 删除其模型修订与 active 指针（不影响既有 310 个业务类型）。识别任务/附件为本地验收数据，按需清理。

## 8 腾讯云部署（2026-12-11）

- 发布目标：`43639e12`（main），生产主机 `192.144.136.178`。
- 发布通道：仓库新增 `.github/workflows/tencent-manual-deploy.yml`，仅在 `workflow_dispatch` 且输入 `DEPLOY` 时运行，使用 `tencent` environment 的 SSH secret 与 host/user/known_hosts 变量；不读取 `TENCENT_DEPLOY_ENABLED`，也不要求同 SHA 的 CI 成功（按用户要求忽略 CI 故障）。工作流 run `48679501960` **成功**。
- 首次两次尝试在 `verify.mjs` 失败：匿名 `/workbench` 现在重定向到 `/login?reason=session-expired`，旧验收仍断言精确 `/login`。已改为接受 `/login` 前缀并带出实际状态/位置；第三次发布通过。
- 发布后实测：`/_metaontoos/release.json` revision = `43639e12…`；`/` 200、`/login` 200、TLS 校验 `ssl_verify_result=0`；匿名 `/workbench` → 303 `/login?reason=session-expired`；`ci_client.py --verify-public` 通过。
- 边界：生产管理员密码未在本次会话中提供，因此未在生产执行真实账号登录与类型工作台写入；本记录不宣称生产业务数据已验收。发布回执与 `release.json` 只证明应用与基础设施验收通过。
- 诊断说明：`release.sh` 保留了一段仅在失败时写入的**脱敏**日志尾部（过滤 token/password/secret/key/authorization），用于在 CI 故障、无 SSH 日志权限时定位问题；成功发布时会话日志只在 root 私有的 `state/logs/<sha>.log`。后续可移除。

## 9 类型化 link-existing 采纳补充（2026-12-11 第二轮）

### 9.1 修复

- `GET /api/ontology/modeling/registration-context?typeId=`：按对象类型的 active 发布版本（或既有 `auto-*` 草稿）返回登记 head；无 `sections.source` 的类型模型用 typed core 合成 workbench 模型，不再 `SECTIONS_MISSING`。
- `RegistrationContextService.load(typeId?)` 与数据登记面板传递 `typeId`；登记输入新增可选 `typeId`，服务端校验。
- kernel-first 登记的 `modelId` 改为 `input.typeId ?? workspaceId`；`auto-reg-*` 草稿写在目标类型下；operation id 纳入模型身份。
- 数据登记通道缺省改为 kernel-first（无内核的测试/旧部署回退 legacy，显式 env 仍 fail closed）。
- 新增 store 精确查询 `listInternalDrafts(modelId)`：登记/采纳 head 不再扫描 600+ 条带定义的目录，首次类型上下文从 17s 降到约 1.5s。
- 识别面板新增“登记当前文件来源”（按所选目标类型）与“发布采纳结果为新版本”：读取 `auto-reg-*` 草稿，保存为下一个用户版本并发布；来源与绑定随版本生效。
- 宿主 `ontology-api-host` 允许 `registration-context?typeId=` 的精确查询；`data-api-host` 允许登记输入 `typeId`，登记请求超时提高到 120s。

### 9.2 实测

- 目标类型 `ot-link-202612110115`：创建并发布 1.0（revision 2）。
- 上传 `recognition-equipment.xlsx` → 解析 → AI 分析 → 对象候选“设备”3 属性。
- 登记上下文 200（`modelId=目标类型`、`modelRevision=2`、`source=active-published`）。
- 登记 200：`auto-reg-…` 草稿 revision 1，taskRevision 3。
- link-existing 采纳 200 `committed` revision 2；草稿来源 1、绑定 1、映射 3。
- 提升保存/发布 200；active 读回 1.1 published、来源 1、绑定 1、映射 3。
- 浏览器面板冒烟：真实上传/识别面板中选择目标类型后，显示“登记当前文件来源”，link-existing 控件可用；截图 `screens/12-recognition-link-existing.png`。

### 9.3 证据

- `verification/lifecycle-20261211/evidence/link-existing-ot-link-202612110115.json`
- `verification/lifecycle-20261211/evidence/ui-link-existing-ot-link-202612110115.json`
- `verification/lifecycle-20261211/link-existing.mjs`（可复跑：`METAONTOOS_ACCEPTANCE_MUTATIONS=true node …`）
