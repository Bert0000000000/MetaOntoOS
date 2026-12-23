# 工作台 DSH 0.3.0-rc.4 适配与浮动输入区避让（2026-12-24）

## 范围与根因

- 工作台升级到 `@deepseek-ai/dsh` 0.3.0-rc.4 后，正式壳层把原生输入区放进 `shell.overlay`。原紧凑停靠层只给 `[data-composer-seat]` 设置透明背景，整个 800×130 的 seat 仍为 `pointer-events:auto`；同时卡片贴底，本体图谱左下角的缩放/重置工具条被覆盖或点击命中的是透明宿主层。
- rc.4 把 Team 模式改为按会话选择且默认关闭；发布预设选择启用 Team 的新受管根 Agent 若没有显式会话选择，会停在 Team 关闭状态。
- Node 26 的 `fetch` 在请求体仍上传时收到宿主提前结束的 413 会得到 `ECONNRESET`；语义入口 4 MiB 保存、数据入口模型影响分析以及本体代理的 recognition 准备上传都触发了该问题。根因是响应先于上传读完而关闭连接，不是业务校验失败。

## 修复

- `src/conversation-dock.mjs`：紧凑 seat、dock 及宽屏根壳对空白区域透明，仅官方卡片 `[data-composer-card]` 与 dock 中的真实交互元素接收指针事件；测量 seat 与卡片底边，紧凑卡片整体上移 80px 避让底部固定控件，画布净空按最终停靠位置计算。主题变量同时发布 `--metaontoos-composer-clearance` 与 `--metaontoos-panel-clearance`。
- `src/composer-canvas.mjs` 与 `OntologyGraphHome.tsx`：图谱舞台 `.moo-graph__stage` 标注 `[data-metaontoos-composer-bounds]`，停靠宽度/位置随桌面详情面板打开而收缩到舞台内；窄屏详情覆层的内部滚动体用 panel clearance 留白，关系与动作可滚到卡片上方。
- `host/feature-policy/index.mjs`：受管根 Agent 在应用启用 Team 的预设时继承 Team 选择；已有显式 `team/mode` 会话事件（含主动关闭）保持不变。`test/dsh-feature-policy.test.mjs` 仅迁移到 rc.4 插件依赖顺序与工具目录 API（`tools.getAll` / 新错误文案），断言强度不变。
- `src/recognition-body.mjs`：新增 `finishOversizedRequest`，对带 `Content-Length` 的超限上传短时丢弃读取（不保留字节、不转发），读完或 150 ms 后给出可读 413；仍超时的不完整上传由既有 `closeIncompleteRequest` 关闭并清理监听。语义、数据与本体代理宿主共用该入口（本体代理覆盖 recognition 的 24 MiB / 2 MiB / 1 MiB 分路上限）；未声明长度的流式超限继续由有界读取即时拒绝。
- `scripts/test-orbit-home-browser.mjs`：按 rc.4 新 DOM 与浮动叠层测量停靠根/卡片/图谱控件，断言卡片不遮控件且控件命中点不被宿主输入层拦截；补充窄屏详情滚动到操作项与节点跳转断言。
- 新增 `test/oversized-upload-response.test.mjs`，覆盖 4 MiB 完整上传可读 413 以及不完整声明超限上传在 300 ms 内拒绝并释放监听。
- 扩展 `test/composer-clearance-layout.test.mjs`：锁定 rc.4 紧凑 dock 的命中范围、卡片上移与实测底边净空、图谱舞台边界标记及窄屏详情留白的静态回归。

## 验证（2026-12-24，本机 Windows / Node v26.14.0）

- `npm run setup --prefix integrations/dsh-workbench` → 退出码 **0**；在独立 `.local/node_modules` 安装 rc.4 并重建（683 packages）。
- `npm run typecheck --prefix integrations/dsh-workbench` → 退出码 **0**。
- `npm run build:platform --prefix integrations/dsh-workbench` → 退出码 **0**（611 files）。
- `npm test --prefix integrations/dsh-workbench` → 连续两次退出码 **0**；727 tests，718 pass，9 skipped，0 fail。`node --test integrations/dsh-workbench/test/recognition-proxy.test.mjs integrations/dsh-workbench/test/recognition-body-timeout.test.mjs integrations/dsh-workbench/test/oversized-upload-response.test.mjs` 连续六次退出码 **0**。
- 双运行时：`METAONTOOS_DSH_REQUIRE_DUAL_RUNTIME=true node --test integrations/dsh-workbench/test/dsh-feature-policy.test.mjs integrations/dsh-workbench/test/dsh-runtime-config.test.mjs integrations/dsh-workbench/test/dsh-runtime-host.test.mjs` → 退出码 **0**；27/27 pass。
- 独立 rc.4 浏览器探针：`node .local/rc4-probe/run-probe.mjs orbit` → 退出码 **0**；10/10 通过，仅 4 条预期上游不可达 503 日志。
- `npm run build --prefix frontend` → 退出码 **0**。
- `node scripts/quality-gate.mjs` → 退出码 **0**；29/29 通过。
- CI 的完整 source 测试命令（本地 Linux 命令在 Windows 展开）→ 退出码 **1**；2130 tests，2119 pass，2 fail，9 skipped。两项失败均为与本轮无关的既有 Windows ACL 用例 `scripts/tests/ontology-storage-runtime.test.mjs` 的 `EXTERNAL_COMMAND_FAILED`（`scripts/ontology-storage.mjs secureDirectory`），不在本轮修改范围；不报告 source 全绿。CI 的 Linux 浏览器/数据库/镜像/发布门禁本轮未触发，均为**未验证**。

## 状态

本地已修复待生产验证。未重启固定开发实例，未执行生产发布、数据库操作或推送；CI 全绿与生产验证需提交后在仓库既有流程完成。
