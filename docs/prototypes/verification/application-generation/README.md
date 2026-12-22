# 应用交付模块原型验证记录

日期：2026-12-22（Asia/Shanghai）。验证对象：[application-generation-demo.html](../../application-generation-demo.html)。

本记录对应当前成品：**有界模块工作台（FDE 工作台 + 应用中心）→ 显式 DSH 原工作区交接 → 候选验收与人工发布 → 应用中心独立运行窗口 → 应用内 Agent 配置**。它替换了此前将 DSH 三栏内嵌在 FDE 内的旧原型；当前 FDE 与运行态均不存在内嵌 DSH、会话栏或“新会话”入口。2026-12-22 晚些时候按评审反馈完成 UI 精修：应用 Agent 抽屉/遮罩裁切在桌面有界窗口圆角内，toast 留在窗口内，并保持移动端抽屉满屏。此前 27/27、29/29、32/32、23/23、22/22 等报告均为历史，不是本次交付证据。

## 一、最终命令与结果

在仓库根目录执行：

```text
node --check docs/prototypes/application-generation.src/app.js
node docs/prototypes/application-generation.src/build.cjs
node --check docs/prototypes/verification/application-generation/verify.cjs
node docs/prototypes/verification/application-generation/verify.cjs
```

| 命令 | 退出码 | 结果 |
| --- | --- | --- |
| `node --check docs/prototypes/application-generation.src/app.js` | 0 | 源码语法通过 |
| `node docs/prototypes/application-generation.src/build.cjs` | 0 | 生成 `built docs\prototypes\application-generation-demo.html (292103 bytes)` |
| `node --check docs/prototypes/verification/application-generation/verify.cjs` | 0 | 验证脚本语法通过 |
| `node docs/prototypes/verification/application-generation/verify.cjs` | 0 | **RESULT 20/20 passed · 292103 bytes · 0 failed · 36 screenshots** |

- 报告生成时间 `2026-12-22T14:33:36.427Z`（北京时间 22:33:36），`revision=2026-12-22-approved-bounded-ui-polish`。以 [`verification-report.json`](verification-report.json) 的 `generatedAt` 为最终时间事实；每次运行覆盖 JSON、Markdown 与截图。
- 成品：**292103 bytes**，SHA-256 `ec1ce84fd692cfbbba4a4977d42e9e6547755760a3e96df304be9cf932231a81`。脚本检查 01 会以当前 `template.html + styles.css + app.js` 重新构建并逐字节比较；JSON `artifact.bytes/sha256` 与磁盘一致。
- 浏览器：Windows 无头 Chromium Chrome/156.0.8078.4，通过 [`cdp-helper.cjs`](cdp-helper.cjs) 驱动；仅打开 `file://` 离线成品。第 20 项断言最终 `pageErrors=[]` 且无 `console.error`。测试共记录 **36 张**截图。
- 仅修改本任务原型源文件、构建成品、验证和说明；未修改正式 MetaOntoOS 工作台、DSH 宿主/插件、后端、CI、依赖或部署配置；未 commit/push。仓库中其他并发会话的文件未纳入、未回滚。

## 二、20 个回归场景组

以下每组包含多条断言、DOM/状态与几何检查：

| 检查 | 覆盖与关键证据 |
| --- | --- |
| **01 自包含与离线边界** | 单文件内联样式/脚本，无外链、网络请求、WebSocket、localStorage/sessionStorage；不读取 `window.__DSH`、`window.parent`/`window.top`、父窗口 `postMessage`、`document.cookie` 或 IndexedDB；保留响应式与 reduced-motion；源重构建与成品字节一致；旧版嵌套 DSH 标记不在产物中。 |
| **02 FDE 有界交付目录** | 唯一模块窗口 `data-module=fde`；无旧平台顶栏、`.dsh-workspace`/会话/输入区；6 张项目卡、6 个唯一 `dsh-ws-*`；每卡有“在 DSH 中…”动作但没有“新会话”；页面说明“会话与产物由 DSH 托管”“不复制 DSH 会话框架”；桌面窗口位于舞台内且无横向溢出。 |
| **03 FDE 筛选与搜索** | 初始未交付候选筛出巡检/供应商 2 项；组合搜索供应商 1 项；不存在词为空态；清除恢复 6 项及空搜索框。 |
| **04 DSH 显式交接** | 点击“在 DSH 中打开”只出现原生交接弹窗；包含 `dsh-ws-7c41`、唯一绑定、交接上下文与“不启动真实 DSH/不调用模型”说明；初始焦点在确认按钮；确认后弹窗关闭、仍停留 FDE、无 DSH 或会话 DOM、只出现交接 toast，焦点回原按钮。 |
| **05 新建交付项目** | 打开“新建交付项目”弹窗；空名称与重名被拦截；合法“仓储盘点差异追溯”/仓储物流/新目标应用提交后新增 7th 项目，分配未复用 `dsh-ws-7e2b` 并停在交接弹窗；新卡为方案中，只有“在 DSH 中开始建设”，无候选/运行按钮；应用中心仍 4；不会出现旧会话输入区。 |
| **06 应用中心目录与操作** | 初始仅 4 个可运行应用，顺序“设备巡检助手、质量异常闭环、EHS 隐患上报、新员工入职办理”；无建设中/待验收项目、无新会话/项目卡；试运行筛选 2 项且计数正确；叠加搜索“质量管理”命中质量异常闭环 1 项；不存在词空态；清除恢复 4 项。 |
| **07 独立运行窗口与默认业务前台** | 从试运行筛选进入质量异常闭环：无模块顶栏、FDE、DSH；`.runtime-screen[data-runtime-app=quality]` 存在；默认 `mode-business` 激活、`mode-admin` 未激活；运行容器铺满独立 `.proto-window.app-window` 且在视口内；顶栏含应用名、返回中心、双模式；退出回应用中心保留试运行筛选和原卡焦点。 |
| **08 候选验收隔离** | 供应商候选 v0.5.0 打开独立 `.preview-window`，无模块壳/DSH；文案标明“尚未进入应用中心”，包含应用内 Agent 预告；试办只改变预览并提示未进入中心；退出回 FDE 且无 app-card、6 项目不变、焦点回验收入口。 |
| **09 新应用确认发布** | 供应商候选 open publish modal：展示 `P-2026-012`、`dsh-ws-5a10`、v0.5.0→试运行。名称 `x` 被最短 2 字符拦截；重名“设备巡检助手”被拦截；改名“仓储盘点差异助手”后确认 → 回应用中心，app-card 4→5、`app-supplier` 试运行 v0.5.0、页签计数 5、发布 toast；进入新应用运行窗口标题与状态正确。 |
| **10 已有应用确认升级** | 巡检候选 v1.4.0 → 更新确认弹窗，说明不会直接替换线上版本；应用名沿用且只读；确认后应用总数仍 4，inspection 卡更新为 v1.4.0 试运行，有更新 toast。 |
| **11 运行管理五区与交接** | 巡检运行态默认业务页有指标和 Agent 入口；切 `mode-admin` 后概览可见，无 FDE/DSH；依次查看已授权成员、应用 Agent、运行数据、审计记录，五导航按钮都有可见宽度，初始审计 6 条；“在 DSH 中迭代”只打开交接弹窗，取消仍留在原运行态，可切回业务工作台。 |
| **12 暂停/恢复确认与审计** | 暂停先原生确认模态并注明离线；取消状态仍运行中；确认后状态与按钮变已暂停/恢复对外服务、toast；切业务台显示暂停横幅且业务主按钮 disabled；恢复回运行中并可再次办理；审计记录 6→8，含暂停与恢复两条最新记录。 |
| **13 运行态应用 Agent** | 巡检应用打开 `#agent-panel`，身份“仅当前应用”、离线声明、建议问题；几何检查要求 `.agent-overlay` 为 `position:absolute`、`overflow:hidden`，运行屏幕继承窗口圆角，overlay/scrim/drawer 边界都在有界应用窗口内且 overlay 与运行屏幕边界一致；发送请求只出现待确认草稿（取消/确认按钮）；取消后草稿消失且无回执；再次发送确认后出现 `演示回执 D-XXXX` 与 toast，且 toast 为显示态、完全落在窗口内并留出边距，业务页追加“Agent 草稿…已提交”记录；关闭抽屉仍在运行应用、无 DSH 容器。 |
| **14 应用 Agent 配置隔离** | 管理→应用 Agent 说明“不是 DSH Agent”“仅作用于设备巡检助手”。名称 `X` 触发 2–30 字符错误且修订仍 r1；合法名称“巡检配置助手”、模型 `deepseek-pro`、问候与提示词保存后显示 r2 与已保存 toast；退出并打开质量异常闭环的管理配置，其名称非巡检配置、模型仍 `deepseek-flash`、修订仍 r1。 |
| **15 可访问名、焦点、重置** | FDE、新建弹窗、应用中心、运行态无未命名可见控件；新建弹窗初始焦点 `new-project-name`，取消后回 `btn-new-project`；交接弹窗初始 `btn-dsh-open-handoff`，取消后回 `dsh-open-inspection`；退出应用后重置回 FDE 初始 6 项目，中心恢复 4 应用且本轮发布的新应用不再存在。 |
| **16 移动端 FDE 与中心** | 390×844 无横向溢出；`.proto-window` 与项目卡、边界提示均在视口内；模块切换存在；无旧导航或 DSH 会话元素；应用中心单列，4 张卡边界都在 0–390。 |
| **17 移动端独立运行** | 390×844 应用运行铺满视口；顶栏有应用名/返回；业务前台与运行管理无横向溢出；打开应用 Agent 后遮罩与抽屉均精确覆盖 0–390 × 0–844，且无横向溢出；关闭后切运行管理，五个管理页签都在 0–390 且可见；滚动可命中去暂停/恢复按钮；应用 Agent 配置表单在视口内。 |
| **18 移动端交接与新建表单** | 390×844 DSH 交接卡在视口内，确认按钮不越界；新建交付项目卡与提交按钮在视口内可命中，空名称校验仍生效。 |
| **19 1024×768 中间宽度** | FDE 有界窗口留在视口、操作存在；应用中心网格为两列；进入运行管理无横向溢出，`scrollIntoView` 后暂停按钮在视口内可命中。 |
| **20 运行时健康** | 所有场景结束 `browser.pageErrors.length === 0` 且 `consoleMessages` 无 error。 |

## 三、验证与人工复查中实际处理

1. **旧验证脚本与新架构不一致，先校准证据口径**：新原型应用 ID 采用 `inspection/quality/...` 而非旧 `app-inspection`；运行页不再是 `#main-content`；桌面运行改为模块内独立有界窗口而非全视口；重置须先退出运行；1024 应用中心为两列。逐条按当前实现和设计修正测试与标题，核心断言（离线、隔离、确认、状态、焦点、溢出）未放宽。首次重写回归 11/20，经校正后到 18/20，再修正两个过期断言后 20/20。
2. **业务搜索词与数据不一致**：应用中心叠加搜索原用“供应链”在该应用领域/能力字段无命中；改用质量异常闭环的真实业务域“质量管理”验证筛选与搜索交集，命中 1 项。空态仍另测。
3. **运行窗口几何断言**：按批准设计检查 `proto-stage-runtime` 内 `.proto-window.app-window` 与 `.runtime-screen` 尺寸一致、不超视口，而非旧版覆盖 viewport；390 移动端仍检查铺满。截图 08、13、36 复核有界窗口中的业务页、概览和可滚动到达的控制。评审指出截图 22–24 中 Agent 抽屉/遮罩用 `position:fixed` 会越出有界圆角窗口、toast 压到窗口下沿；根因是覆盖层相对浏览器视口定位。修复为相对 `.runtime-screen` 的 `position:absolute` 覆盖层并由圆角裁切，桌面 toast 抬到窗口底边上方，移动端仍全屏抽屉；回归新增桌面窗口/遮罩/抽屉/toast 几何断言与移动端满屏抽屉断言。
4. **应用中心卡片排布**：初版宽屏因 auto-fit 出现 3+1 张卡，改为稳定四列网格；12 月 22 日最终截图 06 与发布后 11 均为 4 列（5 张时次行左对齐）。1024px 媒体查询为 2 列，移动端 1 列。回归第 19 项实际统计 `gridTemplateColumns`。
5. **职责文案统一**：运行管理右上原“前往项目建设工作区”改为“在 DSH 中迭代”，符合只交接不嵌入；测试同步验证点击只开交接弹窗。模块/验证标题统一区分桌面有界窗口与移动端全宽，避免“全屏”歧义。
6. **产物与临时文件收口**：最终 `build.cjs` 生成 292103 bytes，重新跑完整 `verify.cjs` 覆盖报告和 36 张截图。删除本轮调试/临时文件：`_diag.cjs`、`_smoke-boundary.cjs`、`_probe*.cjs`、`_probe*-out.txt`、`_review/`、`_layout/`、`_check-layout.cjs`；保留源、构建、`verify.cjs`、`cdp-helper.cjs`、报告与截图。

## 四、截图索引（36 张）

均位于 [`screenshots/`](screenshots/)，像素尺寸与 SHA-256 见 JSON 报告。

| 文件 | 内容 |
| --- | --- |
| `01-fde-projects-desktop.png` | 1440 FDE 有界交付目录，6 项目/6 DSH 唯一工作区；无嵌套新会话 |
| `02-fde-filter-acceptance-desktop.png` | 待验收筛选 2 项 |
| `03-dsh-handoff-modal-desktop.png` | “在 DSH 中打开项目工作区”交接弹窗及上下文 |
| `04-new-project-modal-desktop.png` | 新建交付项目模态 |
| `05-fde-created-project-desktop.png` | 新建 7th 项目与唯一工作区，仍为方案中 |
| `06-application-center-desktop.png` | 应用中心初始四列 4 个可运行应用 |
| `07-application-center-empty.png` | 应用中心搜索空态 |
| `08-runtime-business-desktop.png` | 质量异常闭环独立运行窗口的业务前台 |
| `09-candidate-preview-desktop.png` | 供应商候选 v0.5.0 验收窗口（尚未进入应用中心） |
| `10-publish-confirm-modal-desktop.png` | 新应用发布确认与名称校验通过 |
| `11-application-center-published-desktop.png` | 发布后应用中心 5 项（新应用试运行） |
| `12-update-confirm-modal-desktop.png` | 巡检 v1.4.0 更新确认（应用名只读） |
| `13-runtime-admin-overview-desktop.png` | 运行管理·运行概览（有界运行窗口） |
| `14-runtime-admin-members-desktop.png` | 运行管理·已授权成员 |
| `15-runtime-admin-agent-desktop.png` | 运行管理·应用 Agent 配置初始 r1 |
| `16-runtime-admin-data-desktop.png` | 运行管理·运行数据只读摘要 |
| `17-runtime-admin-audit-desktop.png` | 运行管理·审计初始 6 条 |
| `18-pause-confirm-modal-desktop.png` | 暂停对外服务确认模态 |
| `19-runtime-admin-paused-desktop.png` | 暂停后的运行概览 |
| `20-runtime-business-paused-desktop.png` | 暂停后的业务前台阻断状态 |
| `21-runtime-admin-audit-after-control-desktop.png` | 恢复后的审计 8 条，最新在前 |
| `22-runtime-agent-drawer-desktop.png` | 运行态应用 Agent 抽屉 |
| `23-runtime-agent-draft-desktop.png` | Agent 起草待确认，尚未提交 |
| `24-runtime-agent-receipt-desktop.png` | 确认提交后演示回执和业务页记录 |
| `25-runtime-admin-agent-desktop.png` | 应用 Agent 配置副本（保存前/校验） |
| `26-runtime-agent-config-saved.png` | 保存成功：名称/模型/提示词与修订 r2 |
| `27-mobile-fde.png` | 390 手机 FDE 单列模块 |
| `28-mobile-application-center.png` | 手机应用中心 |
| `29-mobile-runtime-business.png` | 手机独立运行窗口：业务前台铺满视口 |
| `30-mobile-runtime-admin.png` | 手机运行管理，五项导航同屏可达 |
| `31-mobile-runtime-agent.png` | 手机应用 Agent 配置 |
| `32-mobile-dsh-handoff.png` | 手机 DSH 交接弹窗 |
| `33-mobile-new-project-modal.png` | 手机新建交付项目表单 |
| `34-fde-1024.png` | 1024×768 FDE 有界窗口 |
| `35-application-center-1024.png` | 1024×768 应用中心两列 |
| `36-runtime-admin-1024-reachable.png` | 1024 运行管理滚动至主操作可达 |

## 五、未验证与边界

- 未启动或接入真实 DSH，未调用任何模型/LLM、代码生成流水线、容器、NocoBase、业务后端、数据库、身份/授权、Git 或发布平台；页面中的 FDE 交付、交接上下文、候选验收、版本发布、运行监控、成员名单、审计、暂停/恢复、应用 Agent 草稿回执与配置全为纯前端示例或内存状态，刷新重置。
- 不证明真实权限隔离、持久化、幂等、审批/审计合规、自动编码质量、跨系统一致性或生产可用性。`复制交接说明` 等纯浏览器交互不等于真实宿主集成完成。
- 仅验证 Windows 无头 Chromium Chrome/156 的脚本操作与截图；未验证 Firefox/Safari、真机触控、中文输入法、屏幕阅读器或真实用户并发。未运行仓库生产质量门禁，因为未改生产代码或 CI；本次只针对独立原型。
- 未执行 git commit/push、部署、生产数据库操作；文档更新不改变成品字节。形式化 DSH 接入、真实宿主打开与升级兼容测试均未实施，原型隔离边界见源 README 第六节。
