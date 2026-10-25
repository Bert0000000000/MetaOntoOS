# HTTP 来源快照到本体对象：映射、治理与复检

2026-10-25。本批执行已批准目标架构的 G2 下一步。用户明确要求先将已验收代码提交合并到 main，再推进下一轮；main 已快进并推送到 `551a6ad9`，合并后隔离回归 315＋151＋76 项通过。远端 CI 40189147119 因账户账单限制未启动，所有作业 runner_id=0、steps=0，不能标为通过。

## 1 交付范围与职责

交付一条可操作链路：选择平台已完整保存的 HTTP copy 快照 → 选择已发布当前模型与对象类型 → 配置主键及字段转换 → 预检并保存问题 → 从来源取得新快照后复检 → 显式确认物化 → 从本体数据读取对象及来源版本。

本批先完成对象映射。来源关系映射、跨来源身份归一、任意脚本转换、自动调度、源系统写回及全量迁移分别保留后续范围。没有实现的动作不提供模拟按钮。

来源系统仍拥有外部事实；原始 HTTP run_rows 不改写、不重取代替存量快照。Neo4j 对象是标明来源的只读物化对象，普通 putObject 不得覆盖。模型定义、当前发布指针仍由本体内核管理。本批映射参数是一次执行的固定物理转换依据，保存在 PG 运行记录，不新增另一份本体语义规则权威；权威来源绑定与每个对象修订的来源证据存入 Graph。

## 2 输入、身份及转换

仅接受当前工作区 active 的 copy 数据集、其 current_run_id 指向的 succeeded＋complete sync 运行。输入从 `integration_run_rows` 一次读全并核对行数；列使用该运行冻结的 columns，不使用后来改过的字段或第一页样本。沿用完整快照最大 2000 行，并对整个物化载荷施加 2 MiB 上限；超过范围明确拒绝，不截断。

计划固定 datasetId、sourceRunId、完整 modelId/version/digest、typeId、identityColumnId 和 fields[{propertyId,columnId,conversion}]。转换只支持 string、number、boolean，必须与目标属性类型一致：数值是完整十进制／指数文本且有限，布尔仅 true/false；空值只可省略可选属性，必填失败。未知列／属性、缺必填映射、重复属性、不合法模型／请求字段拒绝。没有 JavaScript、SQL 或 Cypher 输入。

业务主键取指定列原字符串，非空、无控制字符、无首尾空白，最多 512 单位。对象 ID 为 `src_`＋SHA256(canonical([datasetId,typeId,key]))，模型版本变化仍保持身份；不同来源不擅自归一。重复主键阻断整个批次，已有平台对象或其他来源所有权冲突也阻断。同来源同类型的新快照仅在显式确认后创建下一对象修订。源记录删除不会自动删除已有对象。

每个来源对象修订包含内部 source ref：kind=http-snapshot、datasetId、sourceId、runId、row、keyDigest、inputDigest、mappingRunId、planDigest。读给普通用户时省略 keyDigest，绝不返回原始主键文本作为旁路字段。源值仍按当前字段权限投影。UI 显示“来源物化”、原快照及映射运行引用；历史保存当时来源。

## 3 预检与治理

POST check 保存不可变执行输入／源摘要／模型依据／Graph dataRevision／对象预期修订／问题及汇总。requestId 为 UUID，同 actor 同载荷重放返回同一运行，其他载荷冲突。此阶段不创建或修改 Graph 业务对象。

完整检查所有行，每行记录第一个阻断问题，最多 2000 条内部问题。公开响应最多展示前 200 条并明确 issuesTruncated、issueCount，完整扫描不等于只检查已展示条目。问题只含行号、代码、字段及固定安全消息，不含坏值、密钥或原始主键；空输入阻断。summary 含 totalRows、validRows、issueCount、createCount、updateCount。

previousRunId 可将新快照预检与旧运行关联；必须同数据集、限定于同 modelId 的 typeId 和身份策略。同模型可使用明确展示的新版发布，复检不能因目录排序改换模型；原目标缺失时要求重新选择或新建映射。仅旧问题对应稳定 keyDigest 在新完整输入中出现且该行全部检查通过时计 resolved；仍有问题计 remaining；无法定位或消失的记录计 unmatched，不能宣称已修复。旧运行及问题保持不变，新运行保存 comparison。修正来源／同步新快照才产生新输入，禁止原地改快照或人工勾选“已解决”。

## 4 执行、存储与未知结果

PG `metaontoos_data.mapping_runs` 只保存运行／输入引用／检查依据及回执，不保存可独立编辑的 Graph 对象。FORCE RLS、workspace 作用域；app 可 INSERT／SELECT，UPDATE 仅 revision/status/outcome/updated_at，不能修改已创建 input、actor、request fingerprint。更新状态用 CAS。没有 DELETE 权限。

执行采用一个 Graph 权威事务：先取得工作区写锁；先核对原操作标记以支持幂等；核对预检 Graph 修订、当前模型、来源所有权与全部预期对象修订；批量读取／写入对象、各修订来源以及同事务操作标记。操作 ID 固定 `mapping-<runId>`，receipt={kind:materializeObjects,entityId:runId,revision:1}。不通过普通公开 commands 接收客户端提交的来源对象／值；实际物化内容只能从平台保存的快照重新取得和校验。

Graph 写事务已经使 workspace lockVersion 加一；预检版本 N 在新事务内应对应 N+1，先验操作标记优先于此检查。任一质量／修订／模型／输入变化拒绝整批，不产生部分导入。批量 Graph 接口避免逐行独立事务造成部分成功或大量网络往返。

授权复用 PlatformAuthority：实际账号、持久会话、已发布 Shared。按 Shared → session → source/dataset → run 的锁序，来源／数据集 FOR SHARE 覆盖 Graph 执行，停用／修改不能越过已接纳操作。完整管理入口要求 ontology/read＋write、data/read＋write＋manage，拒绝 own 和 hiddenFields；Graph 提交前再核对授权／时效。提供方认证在租约外；没有账号时不回退宿主所有者。

Graph 与 PG 无全局 ACID。Graph 已确认 committed 或 unknown 后，PG 状态更新／租约提交失败不能改成确定失败；返回已知结果，稍后从 Graph 标记核对并修复 PG 回执。提交响应丢失返回原 operationId 的 unknown，不自动重试。显式 reconcile 使用 Graph 工作区串行屏障读标记：匹配则 committed；在屏障完成且无标记时才可 not_committed，要求新预检；屏障自身结果未知则仍 unknown。核对历史操作不要求旧 run 仍是 current_run_id，否则正常来源更新会使历史回执永久不可核对。

## 5 API 与界面

固定路径均在 `/api/data/semantic/mapping` 下：GET context、GET runs?page=&pageSize=、POST checks、GET runs/:id、POST runs/:id/apply、POST runs/:id/reconcile。除固定分页外拒绝额外／重复查询，拒绝 caller 身份头与 body 中 workspace/principal/rows/values；JSON 请求 64 KiB，响应 2 MiB。

同源宿主继续用 `/metaontoos-platform/semantic-data-api/mapping/...` 固定转发，唯一平台 cookie＋宿主 Bearer。apply/reconcile 的请求只有 revision；宿主可从 runId 推导固定 operationId，并严格核对 CommandResult／receipt。未知响应保持 unknown，无重定向或自动重试。前端严格校验 DTO、ID、模型引用及操作归属。

固定业务 API（semantic-data、ontology-kernel、data、application）由各自现有的账号及 Shared 权限保护；原生页面、会话、流和升级继续由原生管理员守卫保护。业务请求不额外要求账号管理权限，其已接纳的回执不受原生连接撤销影响；提交与撤权顺序由业务服务租约保障。本批不调整原生权限时限、逐请求检查或撤销策略。

数据中心按六工作区组织：数据资产、数据集成、数据治理、数据运算、运行中心、数据服务。集成保留既有数据源／新建数据集路径并增加对象映射步骤；治理按实际问题运行展示，复检选择新快照；运行中心显示实际映射运行及回执，HTTP 运行仍从其数据集进入；未实现的数据服务明确未开放。普通业务写动作仍由应用中心组织。

预检后先展示创建／更新数、版本和问题，只有 ready 且有当前权限时可显式确认物化。unknown 显示核对按钮；完成后可进入本体数据查看来源。服务／账号变化立即隐藏旧状态，AbortController＋generation 防迟到；无 localStorage 事实缓存。桌面紧凑列表，手机逐步显示详情，避免大 JSON 编辑器和无行为按钮。

## 6 验收与保护

复用已验证隔离 PG 数据库，不给主数据库执行新 SQL；新建本批工作区和 Graph namespace，先验证为空。为保留上一批预览，本批使用回环 56656（官方 UI）、56657（API）、56658（只含合成记录的自有 HTTP fixture）；全部先验空闲。只管理准确记录 PID／参数的自有进程；固定 fixture origin 和地址加入本批私有 dataNetwork，不放宽正式配置。

真实 GoTrue 新账号 → 实际 HTTP 连接器同步坏数据 → 阻断预检且 Graph 无对象 → 新快照修复 → 复检 resolved → 明确确认 → 独立 Graph／PG／官方 UI 读回。覆盖旧快照不变、角色撤销／注销、跨工作区与伪造输入、stale Graph／输入、同 ID 重放、来源对象普通覆盖拒绝、真实 commit 回执丢失及核对、Graph 成功但 PG 状态失败后的恢复。前后核对正式表摘要；schema 变更只在新测试库。构建、精确源码／宿主／浏览器指纹及桌面／手机截图分别留证。

本批的取舍是按来源隔离身份、不自动删除、不开放关系映射或跨来源归一，以及严格完整批次和时点核对；这是有边界的首个物化闭环。若身份策略不适合后续业务，需经本体确认增加归一／迁移规则，不能改写历史导入依据。
