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
- `scripts/test-shared-service-browser.mjs`：不为原生 DSH 新会话恢复已退役的侧栏中心入口，也不弱化断言；验收的 `openSharedCenter` 改走 `browser-support.openCenter`，从常驻账户行返回平台首页后再打开共享配置中心（rc.4 原生会话没有平台顶部导航）。配置路径支持 `METAONTOOS_API_CONFIG`，以便在隔离探针工作区运行；新增 `test/shared-acceptance-navigation.test.mjs` 锁定该导航前置与 `shared-frontend` 就绪断言。
- `scripts/test-platform-browser.mjs` 与 `frontend/tests/website-browser.mjs`：只迁移已退役的界面选择器，保留原验收目标。正式首页现在直接渲染 `ontology-graph-home`（无 `platform-home-orbit` iframe），平台验收改为等待正式图谱首页及其显式落定状态；本体中心现为领域本体生命周期总览，两个验收通过规范的 `[data-ols="new-ontology"]` 新建本体动作确认到达，不再等待旧模型落页按钮「新建 / 编辑本体」。五中心到达、无旧 iframe/原型、会话草稿、官网往返、移动端不溢出与退出等断言保持不变。
- 新增 `test/formal-acceptance-ui-contract.test.mjs`：静态锁定上述两个浏览器验收等待正式图谱首页/落定状态与当前本体中心动作，不得回退到旧 Orbit iframe 或旧按钮文案。
- `frontend/packages/workbench/src/features/ontology/kernel/OntologyLifecycleStudio.tsx`：领域目录、目录总览、本体概念三处「⇪ 上传文档识别」按钮显式设置 `aria-label="上传文档识别"`，装饰符号不再进入浏览器的可访问名称；可见文案和点击行为不变。扩展 `frontend/packages/workbench/tests/ontology-recognition-entry.test.mjs` 断言渲染按钮的可访问名称并静态锁定三处入口。
- 新增 `test/oversized-upload-response.test.mjs`，覆盖 4 MiB 完整上传可读 413 以及不完整声明超限上传在 300 ms 内拒绝并释放监听。
- 扩展 `test/composer-clearance-layout.test.mjs`：锁定 rc.4 紧凑 dock 的命中范围、卡片上移与实测底边净空、图谱舞台边界标记及窄屏详情留白的静态回归。

## 验证（2026-12-24，本机 Windows / Node v26.14.0）

- `npm run setup --prefix integrations/dsh-workbench` → 退出码 **0**；在独立 `.local/node_modules` 安装 rc.4 并重建（683 packages）。
- `npm run typecheck --prefix integrations/dsh-workbench` → 退出码 **0**。
- `npm run build:platform --prefix integrations/dsh-workbench` → 退出码 **0**（611 files）。
- `npm test --prefix integrations/dsh-workbench` → 加入验收导航回归后退出码 **0**；728 tests，719 pass，9 skipped，0 fail。`node --test integrations/dsh-workbench/test/recognition-proxy.test.mjs integrations/dsh-workbench/test/recognition-body-timeout.test.mjs integrations/dsh-workbench/test/oversized-upload-response.test.mjs` 连续六次退出码 **0**。
- 加入正式验收 UI 契约回归后的最终 `npm test --prefix integrations/dsh-workbench` → 退出码 **0**；730 tests，721 pass，9 skipped，0 fail。`node scripts/quality-gate.mjs` → 退出码 **0**；29/29 通过（含 QA-01）。
- 双运行时：`METAONTOOS_DSH_REQUIRE_DUAL_RUNTIME=true node --test integrations/dsh-workbench/test/dsh-feature-policy.test.mjs integrations/dsh-workbench/test/dsh-runtime-config.test.mjs integrations/dsh-workbench/test/dsh-runtime-host.test.mjs` → 退出码 **0**；27/27 pass。
- 独立 rc.4 浏览器探针：`node .local/rc4-probe/run-probe.mjs orbit` → 退出码 **0**；10/10 通过，仅 4 条预期上游不可达 503 日志。
- 独立 rc.4 共享服务验收（隔离随机工作区；`CI=true METAONTOOS_PLAYWRIGHT_PACKAGE=.github/ci/package.json`，经探针运行完整 `scripts/test-shared-service-browser.mjs`）→ 退出码 **0**；13/13 PASS，包括「发布Team后官方网页可新建会话，原生输入区可编辑且无模型请求」及后续并发、断网恢复、390px 与数据库一致检查。未触及固定开发实例。
- 验收选择器迁移后的独立 rc.4 探针：`node .local/rc4-probe/run-probe.mjs platform` → 退出码 **0**，`test-platform-browser.mjs` 8/8 PASS；`node .local/rc4-probe/run-probe.mjs frontend/tests/website-browser.mjs`（临时自有 Vite 5174 代理至探针 3201，验完关闭）→ 退出码 **0**，`website-browser.mjs` 9/9 PASS。探针产生的 `frontend/verification` 截图与报告已恢复，不进入提交。
- `node --test integrations/dsh-workbench/test/formal-acceptance-ui-contract.test.mjs` → 退出码 **0**，2/2 pass。
- `npm run build --prefix frontend` → 退出码 **0**。
- `node scripts/quality-gate.mjs` → 退出码 **0**；29/29 通过。
- CI 的完整 source 测试命令（本地 Linux 命令在 Windows 展开）→ 退出码 **1**；2130 tests，2119 pass，2 fail，9 skipped。两项失败均为与本轮无关的既有 Windows ACL 用例 `scripts/tests/ontology-storage-runtime.test.mjs` 的 `EXTERNAL_COMMAND_FAILED`（`scripts/ontology-storage.mjs secureDirectory`），不在本轮修改范围；本地 source 不报告全绿。
- 首次提交 `ad735f9e` 的 GitHub Actions run `51390478667`：**Source tests and builds、Workflow validation、Merge quality gate 与五个 prototype Browser job 均 success**；仅 `Browser (website and official dsh)` failure。失败定位为上述验收 helper 在原生 DSH 新会话里直接点击未挂载的 `metaontoos-center-SHARED`，超时；基线 `e1301b86` 同一用例也已同样超时。隔离 rc.4 探针实跑修复后的完整验收 13/13。
- 第二次提交 `d4e36017` 的 GitHub Actions run `51398663683`（`Browser (website and official dsh)`）：共享服务验收三阶段 **均退出码 0**，隔离 rc.4 证据 `shared-service/report.json` 的 15 项 checks 全部 `passed=true`，`servedClientMatches=true`、`serviceRestartReadback=true`、`readOnlyVerified=true`，`errors` 与 `modelRequests` 为空；同时该 job 仍因两个独立旧选择器失败：`frontend/tests/website-browser.mjs` 等待已退役按钮「新建 / 编辑本体」、`scripts/test-platform-browser.mjs` 等待已退役的 `platform-home-orbit` iframe。CI 其余脚本（orbit、state、effects、globe、layout、performance、runtime、modal、motion、account/bootstrap/entry 等）均退出码 0。本轮已按正式 UI 迁移这两个验收并在隔离 rc.4 探针全量通过，待提交推送后的新 CI 复验。
- 第三次提交 `7d74df77` 的 GitHub Actions run `51404765636`：官网与平台旧选择器迁移已在 CI 通过，但完整门禁仍失败并暴露两项独立问题。① `Source tests and builds`（2122 pass / 1 fail / 10 skipped）与 `Merge quality gate`（28/29）：QA-01 报 `CI-PLATFORM-ACCEPTANCE-RETIRED-UI 回归命令引用的文件不存在：.local/rc4-probe/run-probe.mjs`，因为缺陷台账的行内命令误包含不入库的本地探针路径；已将命令列收窄为仓库内可执行回归 `node --test integrations/dsh-workbench/test/formal-acceptance-ui-contract.test.mjs`，探针证据保留在正文描述。② `Browser (website and official dsh)` 的 step10 `node scripts/recognition-acceptance.mjs --fixture`：`test-ontology-recognition-browser.mjs` 等待 `getByRole('button',{name:'上传文档识别',exact:true})` 20 秒超时；CI 工件中的 `failure.png` 显示按钮已渲染、页面无异常，浏览器报告 `pageErrors=[]`（4 条 503 为无内核 fixture 的预期读取失败）。根因是可访问名称实际包含可见装饰符 `⇪ `，`exact:true` 无法命中；已为三处正式按钮补 `aria-label`（见上）并补组件/静态回归，未放宽验收选择器。
- 上述修复后的本地验证：`node --test frontend/packages/workbench/tests/ontology-recognition-entry.test.mjs scripts/tests/recurrence-register.test.mjs` → 退出码 **0**，14/14 pass；`node scripts/quality-gate.mjs` → 退出码 **0**，29/29；`npm run build --prefix frontend` → 退出码 **0**；`npm run build:platform --prefix integrations/dsh-workbench` → 退出码 **0**。在已重建的隔离 fixture 上以 `METAONTOOS_ACCEPTANCE_MUTATIONS=true` 和绝对路径 `METAONTOOS_PLAYWRIGHT_PACKAGE` 运行 `node scripts/recognition-acceptance.mjs --fixture` → 退出码 **0**：7 项脚本检查加 1 项范域 PostgreSQL/原件哈希核对共 8 项 PASS，`pageErrors=[]`，`workspaceCleaned=true`；运行产生的 screenshot/report 已恢复，不进入提交。该实跑仅证明修复已在本地隔离验收成立，仍待新 CI 全绿。
- 第四次提交 `9f2c92b4` 的 GitHub Actions run `51412140354`：`Workflow validation`、`Merge quality gate`（29/29，含 QA-01）、`Browser (prototype-data-shared)`、`Browser (prototype-ontology)` 已通过；`Browser (website and official dsh)` 已通过前面的官网/平台验收（step9）、隔离 fixture 识别验收（step10）与镜像构建（step11），但在 step12 `node … backend/scripts/verify-personal-runtime.ts` 的首个检查超时。失败安全报告没有写出凭据；`consoleErrors` 中一条预期 403 与 `businessDenied` 的无业务角色 fixture 403 不是根因。真正的超时定位是 `locator.check` 等待 `getByRole('checkbox',{name:'图片',exact:true})` 15 秒未出现：官方 rc.4 源码在「添加模型」后创建新一行的 `expanded` 默认为 `true`（`createRow(...,unnamed(model))`），而验收 helper 无条件点击一次「模型选项 1」，把刚展开的高级选项折叠了。验收脚本应读官方 `aria-expanded` 状态，只展开当前折叠的行；不在验收脚本中修改官方 UI 或降低断言目标。
- `verification/personal-runtime/browser.mjs` 新增导出 `expandModelOptions(editor, position=1)`：读取模型选项按钮的 `aria-expanded`，仅当其不为 `'true'` 时点击；`configureProviders` 创建主通道时改用它，再勾选「图片」输入类型。`test/personal-runtime-browser-evidence.test.mjs` 新增回归覆盖“rc.4 新建行已展开时不再点击”与“旧版折叠时点击展开”。本地执行 `node --test integrations/dsh-workbench/test/personal-runtime-browser-evidence.test.mjs` → 退出码 **0**，5/5 pass；该单测用官方状态契约 mock 验证，不等于完整 native runtime 验收已通过，后者需由下一次 CI 的 PostgreSQL + Docker + 官方 UI 流程实跑确认。该失败归入台账 `CI-NATIVE-MODEL-ROW-EXPANDED`，修复后待提交推送与 CI 复验。

## 状态

本地已修复：`ad735f9e` 的共享服务验收 helper 修复已在 `d4e36017` 的 CI 中三阶段实跑通过；旧平台/官网选择器迁移已在 `7d74df77` 的 CI 中通过；`7d74df77` 暴露的 QA-01 本地路径问题与识别入口可访问名称问题已在 `9f2c92b4` 的新 CI 前序步骤通过。`9f2c92b4` 的 CI 暴露的 rc.4 模型行默认展开兼容问题已修复并通过本地 helper 回归；待提交推送后的新 CI 全绿与生产验证完成。未重启固定开发实例，未执行生产发布或生产数据库操作。
