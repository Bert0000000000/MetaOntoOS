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
