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
