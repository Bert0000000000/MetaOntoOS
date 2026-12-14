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

[本节由发布后的最终证据替换/补全]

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
