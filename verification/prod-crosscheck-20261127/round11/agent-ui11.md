# Round 11 · 浏览器 UI 验收（单路无并发窗口）

- 被测实例：`http://127.0.0.1:3103`（本机固定实例，未重启、未改源码、未接触生产）
- 磁盘 HEAD：`5bf24a43`；运行版本（`instance.json`）：`6da0c0a2d572ad1fc9097828380431b8b9d2a6e6`，startedAt `2026-11-30T07:38:31Z`
- 浏览器：Chrome（`C:\Program Files\Google\Chrome\Application\chrome.exe`）headless，1440×820，单页签单路
- 脚本：`verification/prod-crosscheck-20261127/round11/agent-ui11.mjs`（round10 rerun 的骨架 + 4 处测量修正）
- 连续运行 3 次：178s（run1，含一次误判重试）/ 125s（run2）/ 128s（run3）；三次 clearance 数值完全一致
- 汇总：**18 项检查 · pass 15 · fail 3 · blocked 0**，其中 P0 0 / P1 0 / **P2 2** / P3 1

## 1. 数据目录底部遮挡（P2 结论：通过，无遮挡）

**结论：数据目录底部不遮挡。** composer 顶部 `666px`，滚动到底后最后一个真实内容元素 bottom `448px`，**clearance = 218px**，且在三个时点完全一致：

| 时点 | clearance | 滚动剩余 | 说明 |
| --- | --- | --- | --- |
| 首屏加载完成后滚到底 | **218px** | 0px（`scrollTop 565 / scrollHeight 1158 / clientHeight 593`） | 真正触底，非滚动不足 |
| 翻到第 2 页后滚到底 | **218px** | 0px | 分页后布局不塌 |
| 翻回第 1 页后滚到底 | **218px** | 0px | 往返后仍稳定 |
| 应用中心（同法交叉验证） | **542px** | 0px | 首个真实内容 `.moo-app-workspace` bottom 124 |

- 三次运行 clearance 序列一致：`[218, 218, 218, 542]`；`12-data-catalog-bottom.png` 与 `14-data-catalog-page1-restored-bottom.png` **字节完全相同（85288）**，即翻页往返后像素一致。
- composer：`[data-testid="metaontoos-chat-dock"]`，`data-presentation="compact"`、`position:fixed`、top 666、height 130；`--metaontoos-composer-clearance = 178px`。
- 预留空间是真实存在的：`[data-metaontoos-main="DATA"]` 的 padding-bottom 178px，`main` contentBox 底边 642（`mainClearance = 24px`），`.moo-data-page` padding-bottom 194px + `::after` 占位。

### 为什么 round10 测不成（U10-70 blocked）——测量缺陷，不是产品缺陷

round10 rerun 的 U10-70 记录为 `{"dock":true,"dockTop":666,"contentBottom":null,"clearance":null,"scroller":null}`。原因有三层：

1. **测量时点错**：round10 在「下一页 → 上一页」点击后立即测量，此时目录内容区处于「正在读取数据目录…」骨架态（`DataPage.tsx:189` 的 `role="status"` 替换了表格），页面里既没有 tbody 行也没有 `[data-metaontoos-scroll]` 容器 → 测点自毁。round11 改为先等读取态结束（轮询 `!loading && rows>0`）再测量，并额外测首屏、第 2 页两个时点。
2. **测点定义错**：round10 用滚动容器的 `getBoundingClientRect().bottom` 当内容底边。数据目录在容器内部用 `::after` 预留了 178px 占位（`data.css:11`），容器底边会落在占位块之下，因此「容器底边到 composer」天然只剩 24px 且与内容是否被压无关。round11 改测**最后一个真实子元素 bottom**（`.moo-dc-panel.moo-dc-catalog`）；round10 的 24 在 round11 记作 `mainClearance`，两者关系清楚：24 是容器边缘间距，218 才是内容 clearance。
3. **环境叠加**：round10 当窗口三路并发，宿主外壳 `/assets/index-*.js`、`/plugins/??…` 出现 503，落地耗时被放大。round11 单路窗口把整轮耗时从 275s 降到 125–128s。

## 2. 各检查结果

| ID | 级别 | 结果 | 关键证据 |
| --- | --- | --- | --- |
| U11-01 | P0 | pass | dev-login 后 `/workbench`：`data-metaontoos-main=HOME`、`data-testid=platform-home` 命中、bodyLen 187、无「选择工作区」聊天壳、无插件加载残留 |
| U11-11 | P0 | pass | `/workbench/ontology/model` → 本体中心落地（`main=null` 属其设计，`.ontology-model-landing` 命中），bodyLen 1976 |
| U11-12 | P0 | pass | 数据中心 `main=DATA`，bodyLen 4064 |
| U11-13 | P0 | pass | AI 中心 `main=AI`，bodyLen 1804 |
| U11-14 | P0 | pass | 应用中心 `main=APP`，bodyLen 1103 |
| U11-15 | P0 | pass | 共享配置 `main=SHARED`，bodyLen 3297 |
| U11-16 | P3 | **fail** | 五深链最终 `pathname` 全为 `/workbench`（`search` 空）：内容正确但 URL 被客户端归一化，无法刷新/分享定位 |
| U11-17 | P2 | **fail** | 首屏可读：ONTO **45434ms**，DATA 5310 / AI 5156 / APP 4156 / SHARED 4439；round10 为 46706ms，三次运行一致 → 真实性能问题 |
| U11-21 | P1 | pass | 见到「正在读取数据目录…」并在 3191ms 内结束；25 行/页、共 148 份；表头含「业务关联」；图例可见；无 alert；页大小选择「25 份」 |
| U11-22a | P1 | pass | 第 1/6 → 第 2/6（1068ms）；首行「演示设备台账」→「采购订单明细」 |
| U11-22b | P1 | pass | 第 2/6 → 第 1/6（1071ms）；首行恢复「演示设备台账」；「上一页」在首页禁用 |
| U11-70 | P1 | pass | 首屏底部 clearance 218px（见 §1） |
| U11-70b | P1 | pass | 第 2 页 218px、往返后 218px；滚动区仍是 `.moo-data-page` |
| U11-71 | P1 | pass | 应用中心 clearance 542px |
| U11-80 | P1 | pass | HEAD `5bf24a43` vs instance `6da0c0a2`；`git diff --name-status 6da0c0a2..5bf24a43` 仅 `M verification/…/round10/final-report.md` → 产品代码无差异 |
| U11-81 | P1 | pass | `/metaontoos-platform/shared-api/history?limit=5` → 200（返回 revision 374 记录）；`?limit=abc` → 400「请求路径无效。」 |
| U11-82 | P2 | **fail** | 共享配置「dsh 功能开关」可打开「版本与更新」，读到 `当前运行版本 v0.2.3-alpha.2`；但 UI 内**没有任何平台 git SHA 标签** |
| U11-90 | P1 | pass | console.error 0、pageerror 0、`/metaontoos-platform/*` 4xx/5xx 0、network loadFailed 0；唯一 HTTP≥400 是本轮探针故意的 `limit=abc→400` |

## 3. 与 round10 对照

| 项 | round10 rerun | round11 | 判定 |
| --- | --- | --- | --- |
| 数据目录底部 | U10-70 **blocked**（contentBottom/scroller 皆 null） | U11-70 / U11-70b **pass，218px** | **已补齐，遮挡问题不成立** |
| 应用中心底部 | U10-71 pass，clearance 24（容器边缘口径） | U11-71 pass，542（内容口径），同一屏 mainClearance 仍 24 | 口径不同、结论一致 |
| 版本一致性 | U10-80 **fail**（记录 ede4f620 ≠ HEAD fd575641） | U11-80 **pass**（记录 6da0c0a2，差异仅 verification/） | 已澄清 |
| 宿主参数白名单 | U10-81 pass | U11-81 pass | 维持 |
| UI 可读版本标签 | U10-82 **fail**（无 git SHA） | U11-82 **fail**（复现；DSH 版本可读） | **遗留 P2** |
| 深链 URL 保持 | U10-16 **fail**（全归一化到 /workbench） | U11-16 **fail**（复现） | **遗留 P3，非回归** |
| 深链落地耗时 | 本体 46706ms（三路并发） | 本体 45434ms（单路） | **新列为 U11-17 P2 性能问题** |
| 整轮耗时 | 274856ms | 125487–128061ms | 单路窗口基线更干净 |

## 4. 遗留与边界

- **U11-17（P2，性能）**：本体中心深链首屏约 45s（其余中心 ~4.4s），单路窗口与 round10 三路并发几乎一致（45.4s vs 46.7s），说明不是并发抖动。需定位是否内核对账/快照加载阻塞首屏。本次仅验收，未改代码。
- **U11-82（P2，可观测性）**：共享配置与运行记录只暴露 DSH 运行时版本（v0.2.3-alpha.2），不暴露平台 revision；对应 round10 U10-82，建议在「版本与更新」或「变更记录」增加 `runningRevision/currentRevision` 与 startedAt。
- **U11-16（P3，可用性）**：五深链 URL 被归一化回 `/workbench`，刷新/分享无法复现中心位置；内容渲染正确，故不致误判为功能故障。
- 噪声说明：run1 曾对 ONTO 触发一次 5s 重试，原因是脚本把「无 `data-metaontoos-main`」误判为瞬态（ONTO 落地页本就不设该属性）；run2/run3 修正判据后 `navRetries=0`，ONTO 两次均单次加载成功。本轮**未出现 503**。
- 边界：Chrome headless、单视口 1440×820、单页签；未覆盖窄屏/缩放、真实多用户会话、键盘焦点链。版本一致性只证明「运行版本与磁盘 HEAD 的产品代码相同」，不等价于验证运行进程已加载 5bf24a43 之后新增的文档类改动（本轮无产品代码改动）。
- 产物：`agent-ui11.json`（含 checks / measurements / revision / 日志原始记录）、`screens-ui11/` 12 张截图、`agent-ui11.run1.json`、`agent-ui11.run2.json`（前两次运行留档，用于可复现性）。
