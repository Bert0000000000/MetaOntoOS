# 本体全生命周期与 UI 本地审视证据（2026-12-15）

审视对象：本地固定实例 `http://127.0.0.1:3103`，真实 Chrome（CDP），桌面 1584×949 / 独立 UI 审查 1500×950，窄屏 390×844。完整报告：[docs/development/2026-12-15-ontology-lifecycle-ui-audit.md](../../docs/development/2026-12-15-ontology-lifecycle-ui-audit.md)。

- `before/`：修复前截图——原生分页按钮、属性表被底部浮动对话卡遮挡、类型 `ot-mfg-0001` 版本记录误显示 0 个版本、数据摘要误报没有生效本体版本、窄屏首屏拥挤且被对话卡遮挡。
- `screens/`：修复后本地实拍——分页与版本目录样式统一、`ot-mfg-0001` 版本记录恢复为 2 个版本、数据摘要读取到已发布 v1.1 / 100 条 / 修订 1687、桌面与窄屏工作台不再被对话卡压住。
- `remaining/`：本轮未修的 UI 问题实拍——图谱节点名截断 + 目标只显示 `ot-anchor-agr`；版本页影响摘要直接铺错误码/UUID/资产散列且版式密集。
- `verified-after.json`：真实浏览器采集的修复后摘要（版本 2 条、分页 1/1、数据摘要完整正文、Pager/版本按钮样式）。
- `composer-clearance-verified.json`：桌面与窄屏的工作台底边/对话卡顶边和裁剪后可见交互元素交集计数（0）。
- `agent-evidence/`：独立 UI 审查 Agent 的原始 DOM 度量（未修改）：`desktop-all-tabs-summary.json` 记录修复前各 tab 被对话卡遮挡的元素数；`mobile-10/11-published-editor-*.json` 记录 390px 下页签/导航溢出到视口外；`desktop-pagination.json`；`desktop-41-draft-inbox-inspect.json`（“草稿箱 0”只对应本地创建草稿，不含已保存内核草稿）。

## 代码修复与本地验证

- `3ef8f90d` fix(ontology): make version history and data summary type-scoped——`/models?modelId=` 精确过滤、版本页按类型独立分页读取、数据摘要优先类型作用域语义读取、当前修订不再误切只读历史；补后端/宿主/前端回归。
- `12c557d9` fix(workbench): style ontology directory controls and reserve composer space——补 `.model-type-pager`、内核工作台版本目录样式，使用宿主 `--metaontoos-composer-clearance` 预留底部空间。
- 本地验证：前端 839/839；内核平台后端 138/138；宿主 `ontology-model-host` + `ontology-orbit-model` 14/14、新增 `modelId` 转发用例通过（宿主整文件仍有基线 256 KiB `ECONNRESET`）；三处 typecheck 0 error；`frontend` 构建通过；质量门禁 29/29。
- 边界：仅本地固定实例验证，**未发布线上**；未向本地内核新增/修改测试数据；L-01~L-14 为代码级待修结论，详见报告，不是在真实库做破坏性写入后的线上事故。

## P0 防线第一组追加证据（提交 a29ff3e9）

- `p0-delete-lock-local-ui.json`：本地真实浏览器打开已保存规范类型草稿 `ot-acpt-202612101752`，唯一「删除对象」按钮 disabled=true，title 说明“不能删除唯一对象；如需下架类型请走类型退役流程”；截图 `screens/07-saved-draft-delete-locked.png`。
- `p0-guards-local-api.json`：真实本地账号调用公开 commands 的只读式拒绝探针——`saveModel(auto-kf-probe)`、`publishModel(auto-kf-probe)`、`activateModel(auto-probe)` 均返回 rejected / `RESERVED_INTERNAL_VERSION`；对 `ot-agr-0010@1.1` 发送非自身形状 saveModel 返回 rejected / `TYPE_MODEL_IDENTITY_LOCKED`；探针前后该类型 revision=2、digest 不变，探针自动版本仍为 404（无写库副作用）。
- 追加回归：前端 841/841；后端 `ontology-lifecycle-public-guard.test.ts` 4/4（含 PlatformKernelService 内存内核集成：规范保存/发布成功、规范类型不能被外部对象保存替换、auto save/publish/activate 被拒且不产生记录/不动 active）；`npm run test:ontology-kernel-platform` 138/138；backend/workbench/host typecheck 与 frontend 构建通过。
- 本地边界：只修正普通账号公开命令与前端路径；受信 InternalModelWriter 仍可创建 `auto-*` 草稿；全局 validation/service 类型血缘根治、内部副本只读 UI、历史异常草稿迁移与幂等提升（L-11）仍待后续。

## P1 可靠性追加证据（提交 91f1ffbc）

- `p1-definite-rejection-local-probe.json`：通过真实前端 HTTP 客户端模块访问本地固定实例，未带会话调用公开 `/commands` 收到真实 HTTP 401，客户端返回 rejected / UNAUTHORIZED；将 fetch 模拟为 ECONNREFUSED 时保持 unknown / reconciliationRequired:true。两次探针均无数据写入。
- 回归：前端全量 843/843；新增结构化 4xx 确定拒绝与 408/425/5xx/非 JSON/网络异常保持 unknown 的 HTTP 客户端测试，以及 HTTP 403 确定拒绝后 WorkbenchSession 清除 pending、保留未保存输入、按钮恢复可操作、提示“服务已明确拒绝此操作，输入已保留”的组件回归。
- 边界：仅本地验证，未发布生产。

## P1 发布基线持久化追加证据（提交 33ef65ed）

- `p1-publish-baseline-local-api.json`：本地固定实例真实 commands 全链路（一次性探针类型 `ot-p3-baseline-probe-20261215`，仅本地保留）——1.0 首次发布无基线；1.1/1.2 草稿保存后均带 `sections.publishBase={version:'1.0',revision:2,digest:'5982b43d…f10b1f7'}`；先发布 1.2 后尝试发布旧 1.1 返回 rejected / `PUBLISH_BASE_CONFLICT`；active 仍为 1.2 且 revision/digest 不变，1.1 仍为 draft revision1；9 项断言全通过。
- 回归：新增后端 `ontology-publish-baseline.test.ts` 2/2；`npm run test:ontology-kernel-platform` 138/138；`ontology-lifecycle-public-guard.test.ts` 4/4；前端发布基线错误码中文文案断言已加入。
- 边界：探针写入仅限本地固定实例，生产无该类型；旧工作区/多对象 legacy 发布路径未改变；上线前保存的规范类型草稿若无 `publishBase`，发布返回 `PUBLISH_BASE_REQUIRED`，需从当前生效版本重建下一版本草稿。

## P1 识别采纳提升幂等与标记恢复追加证据（提交 b4eed462）

- `p1-recognition-retry-local-ui-smoke.json` + `screens/08-recognition-panel-after-retry-fix.png`：本地固定实例重建后，真实浏览器打开识别候选审核面板成功，任务/候选文本正常且无待发布块；新构建 UI 无回归。
- 前端识别提升回归：`recognition-new-type-adoption.test.mjs` 16/16（新增4条：publishBase 元数据被比较忽略且内容仍须精确相等；已有类型发布响应丢失后重试不创建 2.2，只对已发布 2.1 补 promoted 标记；新类型发布响应丢失后重试只补标记，不回退/跳到 1.1；未确认 promoted 标记按账号跨卸载恢复、阻止新采纳、成功后清除且不再出现）。前端全量 847/847。
- 后端 public guard：promoted 内容不变标记在既有 auto-* draft 上允许提交；promoted+内容改动、无 prior 的 promoted payload、auto 发布/激活仍拒绝为 RESERVED_INTERNAL_VERSION；public guard + baseline 测试 6/6、内核平台 138/138。
- 边界：幂等判定依赖读回目标版本/草稿完整内容；未确认标记仅保存在当前浏览器 tab sessionStorage（按账号键），关闭 tab/换浏览器后仍需服务端目录审计；建议后续将发布+消耗合并为服务端单事务 promoteDraft 状态机。

## UI 窄屏导航与页签重排追加证据（提交 370a4f0a）

- `p1-mobile-responsive-local-ui.json` + `screens/09-11`：本地真实浏览器 390×844，顶部栏两行不重叠，业务导航 6 项两行均在视口内，单对象侧栏隐藏；9 个对象页签由隐藏横向滚动改为两行全部可见，滚动到页签后均位于内容可见区（y=219–294），点击「版本」可切换并显示对应面板（lastTabSelected=版本）。所有断言通过。
- 首屏仍需要一次向下滚动才能到页签（初始页签相对内容区顶部偏移 730px），属于后续可压缩的移动端信息密度问题；桌面布局未改变。
- 回归：组件断言单对象目录 `data-single-object="true"` 通过；本地实例重建后实测。未发布生产。

## UI 业务语言与草稿入口澄清追加证据（提交 4f7691ec）

- `p1-ui-readability-local.json` + `screens/12,12b,13`：本地真实浏览器 1600×1100 打开 `ot-agr-0010`：关系页签与本体图谱关系卡均显示「农业·农场 0010 → 农业·领域锚点 · 1:1」，不显示 `ot-anchor-agr`；SVG 节点标题仍截断为「农业·农场 00…」（保留完整 title/aria，后续图谱标签优化）。版本页影响摘要可见提示已业务化（可见文本无 NO_MAPPING_RUNS/APPLICATION_SCAN_UNAVAILABLE 原码），技术详情折叠保留原码和原文；草稿按钮为「查看草稿箱·未保存创建 0」并带 title 澄清不含已保存内核草稿。
- 回归：关系端点业务名/未知回退、影响摘要业务标签/技术详情；前端全量 850/850、工作台 typecheck、质量门禁 29/29 通过。未发布生产。

## 已保存内核草稿列表可见性追加证据（提交 c605ff70）

- `p1-saved-draft-visibility-local.json` + `screens/14,15`：本地真实浏览器第 22 页的 `ot-p3-baseline-probe-20261215` 同时有 active 1.2 和已保存 draft 1.1。卡片显示当前生效 1.2，下方显示「已保存草稿 1.1 · 修订 1」及「打开草稿 1.1」；列表摘要为「共 333 个（生效 332 个 · 含草稿 2 个）」；点击打开后编辑器显示「本体版本 1.1 · 草稿 · 已保存 · 内核修订 1」。
- 组件回归覆盖 active+draft 混合卡片与直达打开；前端全量 851/851、工作台 typecheck 通过。草稿丢弃/删除/归档及多份历史草稿审计仍未闭环，已登记 `docs/quality/recurrence-register.md` LIFE-07。未发布生产。

## 对象/关系跨类型 ID 碰撞防线追加证据（提交 fbb794b4）

- 内核服务不再允许同一 workspace 内的 objectId/relationId 在写入时静默切换到另一 typeId：既有 typeId 不同即返回 `OBJECT_TYPE_CONFLICT` / `RELATION_TYPE_CONFLICT`，不追加 revision、不写 operation marker；同 typeId 正常升版不受影响。
- 回归：`npx tsx --test backend/tests/ontology-kernel-service.test.ts` 14/14；backend typecheck 通过；内核平台套件 139/139。属于内存事务单测，未写本地 Neo4j/生产数据。完整 `(workspaceId,typeId,objectId)` 命名空间迁移仍未实现，不能把本次防线当成 L-01 完整闭环。登记见 `docs/quality/recurrence-register.md` KERNEL-01。

## 类型发布数据兼容前置守卫追加证据（提交 7622b123）

- Canonical 类型发布前扫描该类型所有版本实例：删除仍有实例的对象类型/属性分别返回 `PUBLISH_TYPE_IN_USE` / `PUBLISH_PROPERTY_IN_USE`，扫描超 5,000 条返回 `PUBLISH_DATA_SCAN_TRUNCATED`；公开 `command(publishModel)` 与 `publishModelVersion` 直发端点都接入。
- 回归：`npx tsx --test backend/tests/ontology-type-publish-guard.test.ts backend/tests/ontology-kernel-platform-service.test.ts` 21/21；内核平台套件 140/140；backend/workbench typecheck 通过；前端三个新错误码有中文说明。未写本地真实数据/生产。关系类型删除、映射运行与应用动作等消费者影响未硬阻断，登记 `docs/quality/recurrence-register.md` LIFE-06。

## 直发发布端点基线补齐追加证据（提交 92b34d32）

- `publishModelVersion` 直接端点对 canonical 类型草稿补齐 `publishBase` 检查：缺基线 409 `PUBLISH_BASE_REQUIRED`，基线 version/revision/digest 不匹配 409 `PUBLISH_BASE_CONFLICT`；与公开 `command(publishModel)` 共用 `verifyTypePublishBaseline`。
- 回归：平台服务文件 19/19，定向（含 type publish guard 纯函数）22/22，内核平台套件 141/141，backend typecheck 通过；登记 `docs/quality/recurrence-register.md` LIFE-03。未发布生产。

- 追加：同一守卫也扫描关系实例，删除仍有关联的关系类型返回 `PUBLISH_RELATION_TYPE_IN_USE`（提交 e3963d1a）；定向测试 23/23、内核平台 141/141。

## 图谱节点完整名与计数口径追加证据（提交 f50c0b7c）

- 本地真实浏览器打开 `ot-agr-0010` 图谱：节点文字为「农业·农场 0010」不再截断；副标题为「显示 1 / 共 1 个对象类型 · 0 条关系」；关系卡仍显示业务端点「农业·领域锚点」，无 `ot-anchor-agr`。
- 回归：`node --test frontend/packages/workbench/tests/ontology-graph-labels.test.mjs`；前端全量 853/853；工作台 typecheck。登记 `docs/quality/recurrence-register.md` UI-GRAPH-01；未发布生产。

## 单对象桌面侧栏收敛（提交 032f007e，实拍待补）

- 草稿箱入口移至工作台 header；`data-single-object="true"` 的桌面 workspace 隐藏 230px 对象树并改单列，定义区预期吃回该宽度；多对象 legacy 保留树。组件回归通过，前端全量 854/854、typecheck。
- 本地真实浏览器已补拍（运行时随后就绪）：1600×1100 实测 workspace/definition 均为 1023px，对象侧栏 `display:none`，header 草稿箱可见且能打开；“本体创建草稿箱”截图见 `screens/18`。定义区相比旧布局约 779px 吃回约 244px。外层导航与多对象 legacy 密度仍是后续优化。登记 `docs/quality/recurrence-register.md` UI-SIDEBAR-01。

## 直发发布端点拒绝 auto-* 追加证据（提交 b4875928）

- `publishModelVersion` 在读取 store 前拒绝保留前缀版本，返回 409 `RESERVED_INTERNAL_VERSION`；与公开命令边界一致。平台服务 20/20、内核平台 142/142、backend typecheck 通过；登记 LIFE-05。未发布生产。

## 跨类型/跨版本关系实例内核切片（提交 5cea0fa3）

- `validateRelation` 对 canonical 对象按角色 `objectTypeIds` 放行跨类型/跨版本参与；legacy 共享库仍须 digest 一致；角色不允许仍 `PARTICIPANT_TYPE`。`maxRelationsPerObject` 跨版本统计。
- 回归：`backend/tests/ontology-kernel-service.test.ts` 15/15（新增 alpha—owns→beta 跨类型成功、错误端点拒绝、alpha@2 新关系引用 alpha@1 旧对象）；内核平台 143/143、domain+service 25/25、backend typecheck 0；登记 LIFE-02-KERNEL。
- 边界：仅内核 API 切片；工作台关系表单仍只显示当前工作模型对象，workbench projection 仍会简化多角色定义，页面/路径/数据服务投影未实测；未重启本地固定实例，未发布生产。

## 类型归属冲突业务提示（提交 3e4817ff）

- `OBJECT_TYPE_CONFLICT` / `RELATION_TYPE_CONFLICT` 不再落通用文案；分别说明对象/关系已属于另一类型或模型、保存不能改写归属、恢复原定义或更换标识。
- 回归：`node --test frontend/packages/workbench/tests/model-workspace-components.test.mjs` 45/45、workbench typecheck 0；登记 KERNEL-01-UI。仅纯单测，未在页面实点，完整 L-01 键迁移仍待办。

## 本轮本地固定实例重建（提交 daddb87a）

- `npm run dev:restart` exit 0；dev:status current=running=daddb87a4b0bf52f92b9b326ace7a5ff5b7f0940，platformRunning=true、apiRunning=true。
- `GET http://127.0.0.1:3103/` 200 text/html；`GET http://127.0.0.1:3104/health` 200 `{"ready":true,"scope":"local-development-workspace"}`。仅入口与健康实测；新关系写入/错误文案未做浏览器实点（由单测覆盖）；未发布生产。

## 工作台跨类型关系与保存读回修复（提交 41d09749、4606fcb6）

- **L-02 工作台切片（41d09749）**：关系定义表单可看到已发布目录的其他对象类型（标“其他类型”），实测起点 `跨类型关系实测甲`、终点 `跨类型关系实测乙（其他类型）`；typed `roles` 经工作台投影的 `roleContract` 无损往返，改端点/基数或畸形合同才回退简化角色。单测 `model-workspace-editor.test.mjs` + `ontology-workbench-projection.test.mjs` 24/24，workbench typecheck 与前端全量 861/861 通过；登记 `LIFE-02-WORKBENCH`。覆盖的是**关系定义**编辑，不把未验证的页面/路径/数据服务跨类型实例消费写成完成。
- **真实页面发布并首次保存新版本**：本地已有 1.1 发布只读（revision 4）→ 点击新建版本 1.2（revision 1 draft）→ 修改关系说明保存。操作前 1.1 已发布且 `roleContract` 恢复为跨类型角色；1.2 保存后原始 GET 与 UI 复核都确认说明更新、typed roles 仍为 A→B、B 类型独立未被修改，`publishBase` 指向已发布 1.1 revision 4 / digest `abb4e075…`。
- **F-24 读回误判（4606fcb6）**：上述首次保存实际已写入 1.2 revision 1，但页面显示“已提交修订的本体版本标识、状态或摘要不一致。”和“读回待恢复”。修复前截图 `remaining/l02-readback-error-before-fix.png`。根因是服务端首次保存自动加 `sections.publishBase`，前端却用原始 payload 的 canonical digest 与服务端回读比较；不是数据丢失。新增 `acknowledgedSaveDigest` 仅在规范单对象、基线为严格闭合三字段形状时把服务端基线纳入摘要重算；内容被替换或畸形基线仍拒绝确认。新增 3 条回归，`model-workspace-state.test.mjs` 22/22、前端全量 861/861（`.local/l02-frontend-test-final.log`）、workbench typecheck、frontend build、quality gate 29/29 均退出码 0；登记 `LIFE-08`。
- **干净重建后复核**：提交后 `npm run dev:restart` 退出码 0；`npm run dev:status` current=running=`4606fcb6d8498e6e2fa5f46592f76ae939399f66`，platformRunning/apiRunning=true。真实 Chrome 从目录“打开草稿 1.2”进入，显示“本体版本 1.2 · 草稿 · 已保存 · 内核修订 1”、新说明和跨类型关系行，无读回错误；GET revision=1、digest `403df349…2eb82d3`、角色边界保留。截图复跑脚本为 `.local/l02-reopen-final.mjs` 与 `.local/capture-l02-evidence.mjs`。
- **证据与口径**：`p1-l02-cross-type-workbench-local-ui.json` 记录 `publishedRevision=4`、13 项布尔核对全为 true（共 14 个检查字段）与当前 HEAD 重建说明。截图 `screens/19-l02-cross-type-relation-dialog.png`、`screens/20-l02-relation-published-readonly.png`、`screens/20b-l02-publish-confirm-modal.png`、`screens/21-l02-first-save-new-version-confirmed.png`、`screens/22-l02-reopen-saved-new-version.png`；修复前截图见上。注意 `sections.source.working` 是内核归一化快照，不含客户端 `roleContract`；权威角色合同在 typed `relationTypes[].roles`，重新打开时由投影重建。
- **边界**：只操作本地固定实例。探针类型 `ot-l02-ui-a-20261216`（active 1.1 + 已保存 draft 1.2）与 `ot-l02-ui-b-20261216`（1.0）仅留存于本地，生产未触碰、未发布。L-02 的内核实例写入此前见 `5cea0fa3` 节，此处工作台定义编辑与消费验证分开记账；完整跨类型实例消费、L-01 完整键迁移与 L-06 消费者影响阻断仍待后续。

## L-06 发布前活跃应用消费者影响守卫（提交 1606f1ac、d14ee7cc）

- `l06-publish-consumer-guard-local-e2e.json`：本地固定实例真实公开命令 + 真实已发布应用，最终 14/14 项检查通过——发布前应用「已发布」且可执行；保存仅改动作赋值的破坏性候选 `2.2` 后，公开发布返回 HTTP 200 / `rejected` / `PUBLISH_APPLICATION_IN_USE`，候选仍为 draft revision 1、active 仍为 `2.0`、应用仍已发布且可执行；只改对象展示名称的 `2.3` 发布 `committed`，active=`2.3`，应用仍可执行；`activateModel` 回 `2.0` 成功，应用保持可用；临时共享策略/用户组清理成功。证据只保留状态、拒绝码、修订/digest/active 摘要，不含完整模型正文。
- **真实库 RLS 盲区修复**：首次真实执行暴露探针独立保留会话未绑定 `metaontoos.workspace_id`/`metaontoos.operator_id`，FORCE RLS 下应用查询静默返回 0 行。`d14ee7cc` 要求 `operatorId` 并在同一会话短事务内用 transaction-local `set_config` 绑定双作用域，读后 commit/异常 rollback；fake 连接回归覆盖无作用域不可见、双设置顺序与事务后清空，另验证缺 operator 启动即失败。
- **回归与验证口径**：backend `npm run typecheck --prefix backend` 退出码 0；定向 `publish-consumer-probe` / `publish-consumer-guard` / `ontology-kernel-publish-consumer` / `ontology-lifecycle-public-guard` / `application-lock-order` **23/23** 通过；本轮此前前端 typecheck 与全量 **870/870** 通过（L-06 未改前端源码）；`npm run build --prefix frontend` 退出码 0、质量门禁 **29/29**、`git diff --check` 退出码 0。默认 `npm test --prefix backend` 661 项中 631 pass / 17 fail / 13 skip，失败是本地账号未开启的 opt-in/一次性库/真库写入门控，**不能写成整套后端测试通过**。
- **边界**：L-06 本次只阻断会随 active 切换而失效的已发布工作台应用；固定版本的数据服务不受影响，映射运行与其他消费者未纳入，不写成 L-06 完整闭环。本地 `local-ontology` 因此保留 `2.0` active、`2.1`（未修复时误发布的历史版本）、`2.2` 被拒草稿与 `2.3` 兼容已发布版本，本地应用已绑定并保持可用；这些都是本地固定实例开发数据，生产未触碰、未发布。

## L-01 后端类型键命名空间、迁移与工作台类型化读取

- **后端/迁移（提交 `3736a258`）**：`l01-type-key-migration-local.json` 记录本地真库原子迁移 10,012 个节点（对象容器/版本各 5,005、关系容器/版本各 1），迁移后审计 0 待迁移、0 问题；`l01-type-key-runtime-check.json` 记录迁移后经真实 API 的读回：对象按正确 `typeId` 200、错误 `typeId` 404；关系按正确 `ownerTypeId` 200、错误 owner 404。备份仅在本地忽略目录，生产未迁移、未发布。
- **前端修复**：语义数据读取契约新增对象 `typeId` / 关系 `ownerTypeId` 作用域；工作台详情、历史修订、路径预检、关系详情与参与者按已发布目录单义解析并发送对应作用域，回包对象类型与所请求类型不一致即拒绝展示；多类型角色不猜类型。目录保留规范关系的显式 `from` 所有者，后端补显式所有者优先回归。
- **真实页面（本地固定实例）**：`l01-workbench-same-id-local-ui.json` 记录两个已发布类型共用 `shared-l01-20261217`：A 的详情请求带 A 的 `typeId`、切 B 清空后读取 B 的 `typeId`，B 修订 2 与历史修订 1 都带 B 的 `typeId` 并显示正确业务值；截图 [类型 A](<after-l01-ui-same-id-type-a.png>)、[类型 B 历史修订 1](<after-l01-ui-same-id-type-b-history-1.png>)。`l01-workbench-relation-scope-local-ui.json` 记录 `demo-device-link-001` 详情带 `ownerTypeId=ot-demo-0001`、点击参与者带 `typeId=ot-demo-0001&revision=1` 并正确回到业务对象字段；截图 [关系详情](<after-l01-ui-relation-scoped.png>)、[参与者回到业务对象](<after-l01-ui-relation-participant-typed.png>)。两份证据均通过并已目视核对截图。
- **回归**：前端定向 53/53（`semantic-read-scope` / `semantic-http` / `semantic-components` / `ontology-workbench-projection`）、前端全量 880/880 通过；前端 typecheck、生产构建、backend 与宿主 typecheck 退出码 0；后端平台服务目录新增显式所有者回归，8 个定向后端文件 67/67；合并质量门禁 29/29、`git diff --check` 退出码 0。完整边界见报告 §1.21。
- **边界**：上述仅本地开发库/固定实例验证，探针类型 `ot-l01-ui-a-20261217`、`ot-l01-ui-b-20261217` 与同 ID 对象只存在于本地；L-01 类型键迁移的不兼容生产切换、旧写者停写与回滚演练未执行。未发布生产。
