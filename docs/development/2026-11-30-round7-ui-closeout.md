# Round7 全功能复测与 UI 收尾

日期：2026-11-30
基线：`c33a3314`（#85 全量过滤扫描）

## 本轮输入

round7 三路独立复测（API / UI / 跨中心）：

- API 37 项：36 pass、1 blocked；#85 的 1200 行翻页过滤实测通过。
- 跨中心 16 条：16 pass，含导入 → 映射 → 语义对象、对象发布/回滚、应用确认/执行/补偿、共享策略、知识入库/检索。
- UI 27 项：25 pass、2 fail：
  - P2：dsh 聊天输入浮层遮挡数据中心与 AI 中心底部内容/按钮；
  - P3：`/workbench` 无 panel 时落 dsh 空聊天壳，而不是平台首页。

## 修复

1. **根路由落首页**（P3）
   - `integrations/dsh-workbench/src/workbench-deep-link.mjs`：新增 `HOME_PANEL`，白名单接受 `metaontoos-home`。
   - `integrations/dsh-workbench/src/client.tsx`：`/workbench` 无 panel 时默认选择 `HOME`。
   - 单测 `test/workbench-deep-link.test.mjs` 同步，4/4 pass。
2. **中心页底部安全区**（P2）
   - `integrations/dsh-workbench/src/client.mjs` 的 `moduleNavCss`：
     `[data-metaontoos-main="DATA"], [data-metaontoos-main="AI"]` 使用 `padding-bottom: var(--metaontoos-composer-clearance, 0px)`。
   - 数据中心与 AI 中心根容器把 composer 高度从布局中扣除，底部行/按钮不再被浮层覆盖。

## 验证证据

本地 `http://127.0.0.1:3103`，Chrome 158 headless，1440×820，dev-login 会话：

| 页面 | 主区 | 内容底 | 浮层顶 | 结果 |
| --- | --- | ---: | ---: | --- |
| `/workbench` | HOME | — | 539 | 平台首页；无“选择工作区” |
| `/workbench/data/catalog` | DATA | 491 | 515 | 不重叠；148 份/124 来源/14,824 条 |
| `/workbench/ai/knowledge` | AI | 491 | 515 | 不重叠；知识库区正常 |

- `--metaontoos-composer-clearance` = `178px`。
- `npm run dev:restart` 成功，imageId `sha256:da511a73...`，3103/3104 running，revision `c33a3314`。
- 质量门禁 27 PASS + 1 WARN（REL-03，本文件补齐后应为 28 PASS）；0 FAIL。

## 未处理

- F3 壳层日志噪声（manifest 401、remoteConnection 403）仍为 P3；
- F4 AI “A2A / MCP 连接”仍为未开放占位；
- 生产 #83（无 active 本体）、#91（登录 401）、#94（生产写路径）仍阻断；
- CI #105 为账户级 Actions 计费阻断，用户已同意暂时忽略。
