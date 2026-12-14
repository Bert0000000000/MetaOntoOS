# 本体管理全生命周期 · 多角色审视与产品逻辑修正（2026-12-15）

**基线**：`ce0ef4cc`（线上 `3fffd750` 的 backend/frontend/integrations 与之无差异）。
**触发**：继续以普通用户视角审视线上环境，用产品、本体架构、API 契约、UX、QA/发布、安全治理六个角色并行审计，并对照 Palantir Foundry Ontology、TopBraid EDG、PoolParty、Stardog、WebProtégé 等产品的生命周期设计。
**审计证据**：`verification/role-review-20261215/*.md`（6 份原始报告，共约 30 万字）。本记录只列本轮确认的结论、已落地的修正、实测与边界。

## 1. 结论摘要

前轮验收的「UI 全链路通过」掩盖了一个真正的产品逻辑缺陷：**文件识别「采纳新建对象」把候选对象追加进了目标类型模型**，产生 `modelId ∈ objectTypes` 且 `objectTypes.length > 1` 的混合容器。它同时违反 ADR 0024「一个本体就是一个对象类型」的不变量，导致：

- 手工编辑器拒绝保存多对象类型，宿主 `models/active?typeId=` 又要求恰好一个对象类型 → 线上 `ot-acc-retest1212` 的 active 读取返回 **502**，而表数据/语义读取却 200，同一类型两套口径；
- 被采纳的「设备」「位置」没有自己的类型模型和 active 指针，无法独立版本化、读取或出现在类型目录；
- 混合模型被当成 legacy library，发布新版本后旧实例会被过滤，不符合「发布新版本不隐藏旧实例」。

同时确认了第二组产品逻辑缺陷：**数据中心的「平台记录」仍用已退役的 `workspaceActive` / 取目录第一个 active 类型**，因此同页业务对象可以切换多个类型，平台记录却只能维护一个；发布后的「创建下一版本」入口被置灰、发布成功提示被状态重置隐藏、已发布页仍显示「未发布草稿」、内部 `auto-*` 草稿被当作普通本体列出。后端还有一个更隐蔽的生命周期漏洞：**内部增量草稿提升为用户版本后从不标记已消耗**，下一次采纳/登记会以旧草稿为 head，可能静默丢掉之后发布的修改。

## 2. 行业对标与修正原则

| 行业产品的做法 | 对本平台的修正 |
| --- | --- |
| Palantir Foundry 将对象类型作为本体管理主体，编辑先进入 working state，保存/恢复需复核，恢复历史是「生成新草稿再发布」而不是原地改历史；active 类型必须先 deprecated 才能删除（[Save changes](https://www.palantir.com/docs/foundry/ontology-manager/save-changes/)、[Restore changes](https://www.palantir.com/docs/foundry/ontology-manager/restore-changes/)、[Statuses](https://www.palantir.com/docs/foundry/object-link-types/metadata-statuses/)） | 保持 ADR 0024 类型独立版本化；**修写入根源而不是放宽宿主校验**：新对象候选必须成为自己的类型模型；已发布版本不可原地修改，修正通过新版本/新类型迁移完成。 |
| TopBraid EDG 把 working copy、评审、批准与生产提交分开，支持版本对比和影响检查（[Workflows](https://docs.topquadrant.com/7.1/user_guide/workflows/)） | 本轮先把「草稿 / 已发布 / 当前生效」的真实内核状态呈现一致，提供可用的下一版本入口；审批/回退 UI/差异仍列后续治理迭代。 |
| PoolParty / WebProtégé 把每次编辑、评审状态与可回滚的 revision 历史作为一等公民（[PoolParty Approval Workflow](https://help.poolparty.biz/pp2025r1/en/user-guide-for-knowledge-engineers/expert-features/the-workflow-dashboard/approval-workflow.html)、[WebProtégé](https://github.com/protegeproject/webprotege)） | 内部 `auto-*` 草稿不得作为第二事实源长期遮蔽已发布版本；提升后必须标记 consumed，历史保留可审计；所有写入仍走内核 CAS 与 operation marker。 |
| Stardog 的 revert 以带说明的新 commit 记录，历史可追溯（[Versioning tutorial](https://github.com/stardog-union/stardog-examples/blob/master/examples/cli/versioning/README.md)） | 类型回退已有 `activateModel` 命令但缺产品入口；本轮明确列为未闭环项，不做「假回滚」或直接改图。 |

## 3. 本轮实际改动

### 3.1 本体=单对象类型：写入不变量、创建路径与存量修复

- **新增新对象类型采纳路径**（`backend/src/recognition/kernel-first-adoption.ts`、`RecognitionToolPanel.tsx`、`features/ontology/recognition/adoption-target.ts`）
  - 识别面板的「目标对象类型」改为「采纳去向」：即使目录里没有任何已发布类型，也可选择「新建为独立本体（来自单个对象候选）」。
  - 该去向要求只选中 **1 个 `kind=object`、`mode=create` 的候选**；命令使用 `payload.modelId = candidate.definition.id`、`expectedModelRevision=0`、`command.expectedRevision=0`，其余候选显式 `skip`。后端以空的规划基线生成只含该候选对象类型的 `auto-kf-*` 草稿，不改动任何已有类型。
  - 发布时新类型首个用户版本固定为 **1.0**；已有类型仍为次版本递增。发布成功后通过普通 `saveModel` 给旧 `auto-*` 草稿写入 `sections.internalDraft={status:'promoted',promotedVersion,...}` 标记；标记失败时保留「发布成功」事实与警告，并只允许重试同一冻结命令，不拿新修订盲写。
  - 已选已有类型时，对象候选的 `create` 属于无效路径：前端 `planIssues` 直接阻断并给出两条可行路径；后端以 `NEW_OBJECT_REQUIRES_OWN_TYPE` 再次拒绝，防止绕过 UI。
- **内核写边界守卫**（`backend/src/ontology-kernel/validation.ts`、`platform-service.ts`）
  - `validateModel` 拒绝 `objectTypes.length>1` 且 `modelId` 命中其中一个对象类型的模型，错误码 `TYPE_MODEL_HAS_EXTRA_OBJECT_TYPES`；旧的 library 容器（modelId 不属于自身对象类型）不误伤，仍可迁移读取。
  - `checkModel` 将新错误码作为校验 issue 返回；前端 `model-messages.ts` 给出可行动中文提示。
- **内部草稿消耗**（`backend/src/ontology/write-model-channel.ts`、`internal-model-writer.ts`、`ontology/repository.ts`）
  - 新增 `isPromotedInternalDraft`；`InternalModelWriter.resolveHead`、`selectInternalDraft`、`OntologyRepository.internalDraft` 与登记上下文均忽略 `internalDraft.status='promoted'` 的保留历史草稿，回落到当前 active 已发布版本。未提升的草稿仍是 head，原流程不变。
- **存量混合模型修复工具**（`tools/ontology-migration/split-adopted-types.mjs`、`repair-mixed-active-types.mjs`）
  - 纯规划器把混合版本拆为 canonical 定义：目标类型得到下一个新版本（只保留自身对象类型、自己的关系与绑定），每个被采纳候选得到独立的 `1.0` 类型模型并带走属于它的绑定；对 actions/flows/rules/semantics/releases 等无法安全拆分的库级内容 fail closed，不静默丢弃。已发布旧版本不改写。
  - 执行器通过真实登录 + 宿主内核命令（`saveModel` / `publishModel` / `activateModel`）操作，不直连数据库/图；默认 dry-run，`--apply` 才写；应用前把旧定义与草稿备份到被忽略的 `.local/`，并输出脱敏迁移报告。旧的混合 `auto-*` 草稿覆写为 clean 单类型草稿并标记 promoted。

### 3.2 平台记录：按全部 active 对象类型维护

- `frontend/packages/workbench/src/features/data/PlatformRecordsPanel.tsx` 不再调用 `workspaceActiveModel`，改用新的纯选择器 `platformRecordTypes(catalog.models)`：
  - 展开目录中全部 `active===true` 条目的所有 `objectTypes`；只列生效版本，不列非 active 历史版本；同一 `typeId` 被多个 active 模型声明时显式标记歧义并禁止写表单；
  - 选中类型后按它的声明 `modelId/version` 懒加载不可变定义；表单字段、读写、历史都传所选 `typeId`；状态 key 包含 `modelId+version+typeId`，切换类型自动清理旧记录/历史/回执；
  - 支持 legacy 混合容器的次类型（待存量拆分前也能维护），UI 文案改为「当前类型 … · 所在模型 …」，不再声称工作区只有一个活动模型。
- 后端 `PlatformRecordService.resolveActiveModel` 无需改动：它本来就扫描所有 active 已发布模型并按 `objectTypes.some(id===typeId)` 解析。

### 3.3 生命周期 UX 与状态统一

- `ObjectDirectoryPage.tsx` / `OntologyWorkbenchEditor.tsx`：已发布版本把 `published/modelVersion/historical` 上下文下传，对象树/标题/版本页签统一按类型版本口径显示，不再出现页头「已发布」而左侧「未发布草稿/尚无正式版本」的自相矛盾。
- 已发布当前版本提供可点击的「创建下一版本」主行动，复用原有 `copyVersion` 流程；只读身份/历史修订有禁用原因说明。
- `workspace-state.ts` 区分「新建对象类型」与「复制出新版本草稿」提示。
- `model-directory.ts` + `OntologyModelWorkspace.tsx`：新增 `typeDirectoryRows` 按对象类型聚合，优先展示已发布 active；过滤 `auto-*` 内部草稿与 `cloud-platform` 工作区容器，显示隐藏副本计数；列表优先显示 `objectTypeName`，技术 id 作为次要标识，不再把内部草稿当普通本体或计入类型数。
- `SemanticDataExplorer.tsx`：不再把 `ot-demo-0001` 技术 id 拆词成 `ot demo 0001`；读取已发布定义获取业务名称；空态区分「搜索无结果」和「当前类型无记录」，说明查看范围并提示不代表其他已发布类型数据丢失，提供切换类型/清搜索操作。
- 识别面板：发布成功提示与错误/警告移出 `adoptionCommitted` 条件，发布后仍可见；采纳成功后写入明确的下一步提示；采纳错误新增新类型/已有类型守卫码的可行动文案，`INVALID_CANDIDATE` 改为提示重复采纳、标识冲突、映射重复等可排查方向；保留更新 `operationId` 幂等冻结与 `reconcile`。

### 3.4 文档与可复跑工具

- `verification/prod-lifecycle-20261215/verify-online.mjs`：只读发布后回归（release SHA、分页目录与全部 active 类型单类型不变量、按类型 objects/table 可用、跨类型平台记录 API 可达）；默认严格 TLS，不输出凭据。
- `verification/prod-lifecycle-20261215/lifecycle-smoke.mjs`：显式 `--mutations` 才写的唯一命名生命周期冒烟（新建类型 1.0 → check → publish → active 读回 → 1.1 新增属性/不可变读回 → 平台记录创建/更新/历史 → 第二类型/跨类型隔离），不删除、不碰已有业务类型。
- `verification/prod-lifecycle-20261215/README.md`：参数、安全闸门、证据结构与边界。
- 语义服务契约补充「类型模型形状」与新错误码；ADR 0024 增补本轮不变量说明。

## 4. 验证记录

### 4.1 本地质量门禁（提交 `8d708cfd` 前）

| 验证 | 结果 | 说明 |
| --- | --- | --- |
| `npm run typecheck --prefix backend` | 0 error | 另补掉一个既有的测试联合类型窄化错误，未改生产契约 |
| `npm run test:ontology-kernel-platform --prefix backend` | **134/134 pass** | 含新增 mixed 模型拒绝、promoted 草稿忽略、迁移规划器等单测 |
| `npx tsx --test backend/tests/recognition-kernel-first-adoption.test.ts` | 20/20 pass（另有 domain/迁移/migration 合计 31 项全过） | 新类型 canonical 草稿、单候选约束、已有类型拒绝第二对象 |
| 前端 `npm run typecheck --prefix frontend` | 0 error | website + workbench |
| `node --test frontend/packages/workbench/tests/*.test.mjs` | **833/833 pass** | 含新增平台记录多类型选择、新类型采纳/1.0 发布、promoted 旧草稿不被复用、失败标记告警与重试 |
| `npm run build --prefix frontend` | pass | 生产构建通过 |
| 宿主 `npm run typecheck --prefix integrations/dsh-workbench` | 0 error | 本轮未改宿主代理 |
| 宿主 semantic/data API 测试 | 74/75 pass | 唯一失败为基线已记录的 256 KiB 请求 `ECONNRESET`（文档多次记载，非本轮回归） |
| `node scripts/quality-gate.mjs` | **29/29 pass，0 warning，0 fail** | REL-03 随本文更新 |
| 真库/Neo4j 新采纳通道用例 | 跳过 | 本机 127.0.0.1:56422/56643 未启动，Docker daemon 不可用；新增 2 条真实 rig 用例已通过 typecheck 加载，无环境时 8 skipped；不冒称真库已执行 |
| 后端完整 `test:recognition` | 未全绿（环境） | 15 项需要固定 PG/Neo4j 或 disposable 工作区；纯单测通过，失败均为连接/环境前置，非断言回归 |

### 4.2 生产发布与数据修复（2026-12-15 00:2x +08:00）

- 发布提交 **`8d708cfda5d9c91a8919000fe02d13c0a05db3af`**，通过受限控制器手工发布；回执 `status=success / release_status=success / exit_code=0`，`previous_revision=3fffd750…`。`https://192.144.136.178/_metaontoos/release.json` 读回同一 SHA。控制器 `verify.mjs`（loopback ready、账号模式、匿名拒绝、跨源拒绝、RLS 与事务读回、数据中心）通过。旧发布树（含已失效的 reset 脚本）被新版本替代。
- **存量修复**（`tools/ontology-migration/repair-mixed-active-types.mjs --apply`，报告 `verification/prod-lifecycle-20261215/evidence/migration-8d708cfd.json`）：
  - 修复前只读预检：active 混合模型 `ot-acc-retest1212`（1.2，3 个 objectTypes，含目标+设备+位置）；目标及各候选在全部已发布版本中的实例数均为 **0**，因此不涉及实例孤儿化；
  - 新独立类型：`engine_4e6ca42c7183c9c9c9ce404510b5ccd7`（设备）1.0 active，`engine_b7433fc8753f76d7ef38ab25a42da347`（位置）1.0 active；「设备」携带原文件来源绑定 1 条，目标类型保留自己的 0 条绑定；旧 1.0/1.1/1.2 保留为历史不可变记录；
  - `ot-acc-retest1212` 新版本 **1.3** 仅含自身对象类型并 active；旧的混合 `auto-kf-ff4b…` 草稿清理为单类型并标记 promoted；canonical 旧草稿 `ot-demo-0001@auto-reg-10be4c…` 经 material 内容比较与 active 1.2 相同，被标记 promoted，避免后续采纳回到旧基线。迁移备份在 `.local/mixed-type-repair-backup-8d708cfd.json`（含旧定义，未入 Git）。
- **发布后只读回归**：`verify-online.mjs --expected-revision=8d708cfd… --page-size=3` → **exit 0，4/4 checks pass，0 defect**（证据 `evidence/readonly-8d708cfd-20261215.json`）。所有 active 条目（含拆分后的设备/位置、原目标、工单、演示类型）均 200 且 `definition.objectTypes` 恰为 `[modelId]`；semantic objects/table 与平台记录接口跨类型可达。
- **在线生命周期写入冒烟**：`lifecycle-smoke.mjs --mutations --run-id=20261215a` → **exit 0，15/15 steps pass**（证据 `evidence/lifecycle-20261215a.json`）。在线创建并发布 `ot-review-20261215a-a` 1.0→1.1（新增属性、旧 1.0 不可变）、`ot-review-20261215a-b` 1.0；在 A 创建/读取/更新/读取两修订历史，在 B 创建记录，A 记录在 B 发布后仍可继续更新，跨类型/对象错配返回 404 `PLATFORM_RECORD_NOT_FOUND`。这两个类型与记录作为本轮唯一命名验收数据保留（内核无删除命令）。
- **真实浏览器 · 平台记录与类型列表**：`ui-platform-records-20261215.mjs` → **exit 0，7/7 pass**（证据 `evidence/ui-platform-records-20261215.json`、截图 `screens/ui-20-ontology-landing.png`、`ui-22-platform-records-selected.png`）。本体列表显示 7 个对象类型（业务名优先、含拆分后的设备/位置与迁移目标 1.3），隐藏 3 个内部工作副本；数据中心业务对象的「平台记录」下拉同时列出 7 个 active 类型，选择非首个类型 `ot-demo-0001` 后加载「设备编码/设备名称/运行状态/金额/位置编码」字段，并真实读回既有记录 `DEV-ACC-b`（修订 2）。
- **真实浏览器 · 文件上传→AI 分析→采纳为独立新本体→发布 1.0：通过**。`ui-recognition-20261215.mjs` → **exit 0，24/24 checks pass**（证据 `evidence/ui-recognition-20261215.json`；截图 `screens/ui-01…ui-10`）。使用独立命名、内容与原可识别设备表等价的 `recognition-equipment-review2-20261215.xlsx`，真实 Chrome 完成：
  1. 上传解析、启动 AI 分析并产出 3 个候选（设备、位置、设备位于位置关系）；
  2. 在「采纳去向」选择「新建为独立本体（来自单个对象候选）」，仅勾选 1 个对象候选；无 plan issues；确认弹窗明确显示独立标识、预期修订 0、首个用户版本 1.0；
  3. 确认后内核返回「已写入内核 draft（内部修订 1），尚未发布」，目标类型为候选自身 id `engine_71f9d91845995442c2fb74cfb2e49124`；
  4. 点击「发布为新对象类型“设备”的首个版本 1.0」，成功提示与「旧内部草稿 auto-kf-… 已标记为已提升（promoted）」同时保留可见；刷新后新类型出现在已有类型下拉（1.0）与落地页；
  5. 落地页隐藏内部 `auto-*` 草稿；平台记录下拉含新类型及全部 active 类型，可加载非首个类型的字段。
- **识别引擎对新构造表格的边界观察**：两次尝试自建的新工作簿（`patrol-robots-20261215`、`patrol-devices-20261215`）在生产「开始 AI 分析」后约 57s/78s 返回通用错误 `ENGINE_VALIDATION：本体引擎校验未通过，原文件和任务已保留，请核对数据范围与业务说明。`，候选数 0；而上述可识别设备表副本成功。当前无法仅凭现象区分是推理模型 schema 输出失败、列名/结构兼容范围，还是模型服务瞬时/配额问题；**把底层 `completion_error`/校验失败统一投影成 ENGINE_VALIDATION 的文案不可行动**，列为后续识别引擎可用性改进项，不把自建表格式标为已验证。
- **验收残留数据**：前两次 UI 脚本在分析阶段/断言阶段中断，留下 2 个失败分析任务、1 个未发布草稿类型 `engine_fc3d…`（隐藏的 auto-kf 草稿）、以及已发布测试类型 `engine_fbe905b70ebf97579a5131ebaba7386f`（第二次运行已发布但因脚本随后在落地页断言失败未走完全部断言）和最终验证通过的 `engine_71f9d91845995442c2fb74cfb2e49124`。连同 `ot-review-20261215a-a/-b` 和测试记录，均按“本轮唯一命名验收数据保留”处理；内核无删除命令，未做任何未审计清理。

### 4.3 安全与运维收尾

- 旧 fallback 管理员口令（旧 release 树中的硬编码值）实测登录生产返回 **401**，当前口令不匹配旧值；当前账号凭据继续只保存在被忽略的 `.local/`，未写入仓库/证据。
- 生产发布使用临时受限 SSH 公钥（保留 `restrict,command=...` 前缀）；发布完成后从服务器 `metaontoos-ci` 的 `authorized_keys` 恢复原 2 行并删除临时备份，本地临时私钥、用户目录临时私钥与本次生成的 `.local/prod-cookie-refresh.json` 一并清除。
- 未执行 `git push` 成功：本地 `main` 已提交代码 `8d708cfd` 与后续验收/文档提交（`262f6f5a`、`ea8f2627`），但 HTTPS `git push` 等待 Git Credential Manager 交互凭据，非交互通道未取得 GitHub 凭据；生产已从代码提交 `8d708cfd` 打包发布（后续两笔仅文档与 `export-ignore` 的验收证据，不影响运行代码）。最终交付时 `origin/main` 仍停在 `ce0ef4cc`，需在具备 GitHub 凭据的环境快进推送 `main`（不改变生产运行版本）。

### 4.4 本地固定实例复验与审视纠偏（2026-12-15 01:0x）

上一版审视主要依据线上验收（当时生产仅 9 个 active 类型、单页目录）与单元/组件测试，**没有先用本地固定实例的真实规模数据实跑**。启动 Docker Desktop 与本地固定实例 `http://127.0.0.1:3103`（`npm run dev:restart`，基于当时 HEAD `1fee91eb`）后，确认真实本地数据为 **331 个 active 类型、332 个可见类型（含 1 个用户草稿）、639 个模型版本、5 个草稿（4 个内部 auto-reg + 1 个用户草稿）**。API 读回显示所有 active 类型确实都是 canonical 单类型模型，但真实页面暴露了两项上一版审视/修复未发现、且属于本轮前端改动的问题：

1. **对象类型列表分页重复（由本轮 UX 修复引入，已在本地复现）**：`typeDirectoryRows` 被直接套在按“模型版本”分页的原始目录页上，没有先跨页按类型聚合。本地 `pageSize=20` 时原始目录 32 页，逐页分组后出现 **344 条行记录、仅 332 个唯一类型、12 个跨页重复类型**（如 `ot-edu-0029`、`ot-eng-0026`、`ot-fin-0013`、`ot-gov-0018`）；这些类型的旧 `1.0` 版本在一页显示为「已发布」，下一页的 active `1.1` 又显示一次「当前生效」。真实浏览器点击 32 页后确认 12 个重复；这是旧组件测试和生产小数据（单页）均未覆盖的回归。
   - **修正**：`model-directory.ts` 新增 `loadTypeDirectory`：按 50 条/页抓取全部有界目录（最多 40 页，钉住首页 `dataRevision`，读取中变化则报错），**全局**按 `typeDirectoryRows` 聚合后由前端按 `TYPE_DIRECTORY_PAGE_SIZE=12` 对类型分页；`OntologyModelWorkspace` 改用该 listing 渲染、翻页与重试，并显示「本页 N 个对象类型 · 共 M 个」。页面切回编辑/返回列表或目录 `dataRevision` 变化会重新汇总。
   - **本地实测**：重新构建并重启固定实例后，真实浏览器逐页点击全部 **28 页**，DOM 共 **332 行 / 332 唯一类型 / 0 重复**；末页 8 条，列表数量与内核目录一致。
2. **平台记录在真实规模下只有技术 ID 标签**：生产 7–9 个类型时下拉有业务名尚不明显，但本地展开 331 个 active 类型后，下拉 option 初始全为 `ot-mfg-0001` 等原始 ID。虽不影响按 typeId 写入，却明显不符合“面向业务用户”的审视结论。
   - **修正**：`PlatformRecordsPanel` 在 `kernel.models` 可用时调用 `loadTypeDirectory` 建立 `objectTypeName` 映射，选项显示「制造·设备台账 0001（ot-mfg-0001）」；`value` 仍保留 `[modelId,version,typeId]` 编码不变，目录名称读取失败仅是标签增强失败，不阻塞写入。本地真实浏览器确认 331 个选项在页面加载约 7.5s 后切换为业务名（首项 `制造·设备台账 0001（ot-mfg-0001）`）。
3. **本地还确认的正确行为**：本体列表隐藏 4 个内部工作副本；已发布类型页面显示「已发布 · 只读」且「创建下一版本」可点击、无旧版「未发布草稿」矛盾；识别面板加载 13 页目录后列出 333 个去向（新建独立本体 + 331 个已有类型）约需 5s；业务对象首屏加载约 6–9s（catalog 约 3.8s），非加载失败。`data:status` 因本机 Neo4j 镜像 ID 与旧 receipt 不一致报 `resources:error`，但既有容器/实例可用，属于本地存储脚本漂移边界，不改变以上 UI 结论。
4. **新增回归**：`model-workspace-components.test.mjs` 增加「版本页边界上的类型只出现一次、全目录聚合并按类型分页」用例；`platform-records-components.test.mjs` 增加业务名称增强用例；前端全量 **835/835 pass**、typecheck 0 error、build 通过。
5. **上线闭环**：本地纠偏已提交为 **`21210035a0a3e7ca1cff4cad1f9509f4a923112f`** 并再次通过受限控制器发布成功（`previous_revision=8d708cfd…`；`/_metaontoos/release.json` 读回同一 SHA）。发布后只读回归 4/4、0 defect；真实浏览器打开生产的业务对象页，9 个 active 类型的平台记录选项均显示业务名 + typeId（如 `设备（engine_4e6ca42c…）`、`验收设备台账 1212（ot-acc-retest1212）`），证据为 `verification/prod-lifecycle-20261215/evidence/readonly-21210035-20261215.json` 与 `ui-platform-records-hotfix-21210035.json`。本轮本地证据同时归档在 `evidence/local-fixed-instance-review-20261215.json` 与 `local-review-screens/`。

### 4.5 首页与本体中心口径统一（2026-12-15）

用户指出本地“首页的数据和本体中心的数据对不上”。真实浏览器复现：**首页显示「1 本体 / 0 业务关系 / 4 本体属性」且只画出一个「生命周期验收对象」节点；本体中心显示 331 个生效对象类型 + 1 个用户草稿（总计 332）**。这不是统计延迟，而是 ADR 0024 后的真实口径错误：

- **根因**：`integrations/dsh-workbench/src/client.tsx` 的 `loadActiveKernelSnapshot` 仍先读工作区级 `/models/active`；ADR 0024 后该指针返回 404，随后 fallback 只取目录中**第一个** active 对象类型并把它当作“整个首页本体模型”渲染。单类型时代这套 fallback 合理，类型库时代则把 1 个类型误报成全部本体。
- **修正（代码提交 `c1c616da`）**：
  1. 内核新增只读接口 `GET /api/ontology/kernel/models/active-overview`：固定同一 `dataRevision` 返回**全部 active 且已发布**的模型记录（`models[]`，按 `modelId` 稳定排序；草稿、历史版本、内部 auto 草稿不进入；检查 `model:read` 与各模型资源权限、数据修订漂移）。
  2. 宿主 `semantic-api-host.mjs` 白名单新增 `models/active-overview`（只读、无查询参数、经宿主令牌转发）；新增控制器/服务/宿主及主页聚合器测试。
  3. 首页 `OrbitHome` 改用新的 `orbitModelSource`：`orbitModelFromActiveOverview` 将全库 active 类型聚合为星图节点、属性与关系（关系按 relationType 的 role 端点连接；缺失 active 端点不画不计数），不再调用单模型 fallback。`modelSnapshot` 保留给原图表通道，不再发布到首页 live source。
  4. 本体中心摘要明确拆分口径：显示「共 332 个（生效 331 个 · 草稿 1 个）」；首页标注「全部已发布对象类型 · 草稿不计入」、无障碍标签「全部已发布对象类型统计，仅统计当前生效版本」。
- **本地实测**（`http://127.0.0.1:3103`，真实浏览器 + 真 API）：
  - 新接口 HTTP 200，404,354 bytes，约 4.3s，`dataRevision=1687`，返回 331 个 active 模型；聚合 **331 对象类型 / 2,461 属性 / 301 关系定义**。
  - 修复后首页 **331 本体 / 301 业务关系 / 2,461 本体属性**，iframe 渲染 331 个节点、无错误提示；本体中心摘要 **共 332 个（生效 331 个 · 草稿 1 个）**，与首页的 331 生效类型一致；草稿差异显式可见。
  - 截图与机器证据：`verification/prod-lifecycle-20261215/local-review-screens/home-overview-331-301-2461.png`、`ontology-center-summary-331-active-plus-1-draft.png`、`evidence/local-home-ontology-consistency-20261215.json`。
- **测试**：后端定向 28/28（含新 overview 路由/服务漂移与 active-only 测试）；前端 835/835；orbit 聚合器 11/11；`backend`、`dsh-workbench`、`frontend/packages/workbench` typecheck 均 0 error。宿主整文件仍有既有 256 KiB ECONNRESET 基线失败，新 overview 用例通过。
- **上线闭环**：`c1c616daa6bed0f5789752717c08515b4c32672f` 经受限控制器发布成功（`previous_revision=21210035…`，`/_metaontoos/release.json` 返回同一 SHA）；发布后只读回归 4/4、0 defect（`evidence/readonly-c1c616da-20261215.json`）。生产真实浏览器验证：首页 **9 本体 / 1 业务关系 / 24 本体属性 / 9 个节点**、标注「全部已发布对象类型 · 草稿不计入」；本体中心「共 9 个（生效 9 个）」与首页一致（`evidence/ui-home-ontology-c1c616da-20261215.json`、`screens/home-overview-c1c616da-20261215.png`）。

## 5. 剩余风险与未闭环项

以下由多角色审计确认，但**不在本轮可安全落地的修复范围**，不得因本轮上线而视为已解决：

1. **跨类型关系实例**：`validateRelation` 仍要求参与者对象 `model` digest 与关系输入完全一致，两个独立类型模型对象间真实关系会被 `MODEL_MISMATCH` 拒绝；ADR 0024 的跨类型关系目前只实现到定义/发布层。需要单独 ADR/迁移与验证。
2. **对象/关系主键命名空间**：内核对象键仍是 workspace 级 `(namespace,workspaceId,objectId)`，不是 `(typeId,objectId)`；两个不同类型写同一 `objectId` 会互相覆盖/改写 typeId。数据映射生成的 ID 通常带类型前缀，但平台记录/自定义来源仍可碰撞。
3. **生命周期终态与治理**：仍无退役/弃用/删除类型或版本、无草稿丢弃、无审批、无产品化回滚 UI、无版本比较主入口、`activateModel` 与 `publishModel` 同权且无原因审计；对象删除固定 501；发布无数据兼容/影响守卫（旧 ReleaseDataGuard 在 ADR 0024 后是 no-op）。行业对标建议的 restore-as-new-draft、deprecated→retired、maker-checker、差异/影响报告列为后续治理迭代。
4. **版本 pin/字段口径**：`page`/`semanticTable` 对类型模型跨版本读并规范化 `item.model`，与单条对象/关系的写入版本、`source.typeVersion` 缺失、字段按请求版本投影不一致；`paths` 与关系基数仍按写时版本过滤。本轮不改，避免把语义迁移风险混入紧急修复。
5. **存量旧混合版本**：修复是「新版本/新类型 + 移动 active」，旧的 1.0/1.1/1.2 仍保留为历史只读记录；按显式 `modelId/version` 可读，但不再是当前生效版本。已发布历史不可变及回滚指针语义未变。
6. **生产基础设施**：TLS IP 证书到期时间 2026-12-20 01:24 UTC，仓库无自动续期；生产外部嵌入仍未配置、Neo4j 冷备份/单机对象存储边界不变；GitHub Actions 可能仍受账单限制，手动发布通道绕过同 SHA CI 证明。安全报告另指出旧 release 树含已失效的硬编码回退管理员口令（当前账号口令已不匹配该旧值，实测 fallback 登录 401）、`.local/` 历史明文凭据、临时 SSH 公钥需清理等事项。
7. **数据行物化**：前轮与本轮验收读回的是映射定义/来源绑定/平台记录，未证明「映射运行 → 列式落库 → 增量/幂等/失败保留上一版本」的物化闭环。
8. **旧命令/旧兼容路径**：`publishObjectRelease`/旧 workspace 模型接口仍在内核与宿主白名单存在，`workspaceActive` 术语与 `DataServiceWorkspace` 等遗留选择器尚未全部清理；这属于契约/权限收敛债务。
