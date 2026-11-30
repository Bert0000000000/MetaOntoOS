# Round 11 · 浏览器 UI 验收（单路无并发窗口）

- 被测实例：`http://127.0.0.1:3103`（本机固定实例；本 agent 未改源码、未提交、未重启实例、未接触生产）
- 浏览器：Chrome（`C:\Program Files\Google\Chrome\Application\chrome.exe`）headless，1440×820，单页签单路
- 脚本：`verification/prod-crosscheck-20261127/round11/agent-ui11.mjs`（沿用 round10 rerun 骨架，修正 4 处测量问题）
- 主产物：`agent-ui11.json` = 针对运行版本 `5bf24a43`（= 磁盘 HEAD）的一次完整复跑；历史：`agent-ui11.run1.json`、`agent-ui11.run2.json`、`agent-ui11.run3-6da0c0a2.json` = 针对启动于 `2026-11-30T07:38:31Z` 的 `6da0c0a2` 的三次运行
- 汇总（主产物）：**18 项检查 · pass 15 · fail 3 · blocked 0**，P0 0 / P1 0 / **P2 2** / P3 1；整轮 125.9s

> 环境变化（重要）：验收窗口内另一 agent 于本地 18:15:17 修改了 `integrations/dsh-workbench/src/personal-runtime-gateway.mjs`（+9/−2）与其测试，18:16:34 重启实例，运行版本由 `6da0c0a2` 变为 `5bf24a43`。四次运行的 clearance 结论一致（见 §1），因此该变化不影响遮挡判定；但运行版本标签已不再能区分「构建时是否包含那 9 行未提交改动」。

## 1. 数据目录底部遮挡（P2 结论：通过，无遮挡）

**结论：数据目录底部不遮挡。** composer 顶部 `666px`，滚到底后最后一个真实内容元素 bottom `448px`，**clearance = 218px**；四个时点、两次运行版本（`6da0c0a2` / `5bf24a43`）、共 4 次独立运行，数值完全相同。

| 时点（主产物 `5bf24a43`） | clearance | 滚动剩余 | 说明 |
| --- | --- | --- | --- |
| 首屏加载完成后滚到底 | **218px** | 0（`scrollTop 565 / scrollHeight 1158 / clientHeight 593`） | 真正触底，非滚动不足 |
| 翻到第 2 页后滚到底 | **218px** | 0 | 分页后布局不塌 |
| 翻回第 1 页后滚到底 | **218px** | 0 | 往返后稳定 |
| 应用中心（同法交叉验证） | **542px** | 0 | 末个真实内容 `.moo-app-workspace` bottom 124 |

- 4 次运行 clearance 序列均为 `[218, 218, 218, 542]`；`12-data-catalog-bottom.png` 与 `14-data-catalog-page1-restored-bottom.png` **字节完全相同（85288）**，翻页往返后像素一致。
- composer：`[data-testid="metaontoos-chat-dock"]`，`data-presentation="compact"`、`position:fixed`、top 666、height 130；`--metaontoos-composer-clearance = 178px`。
- 预留空间真实存在：`[data-metaontoos-main="DATA"]` padding-bottom 178px（`main` contentBox 底边 642 → `mainClearance 24px`）；`.moo-data-page` padding-bottom 194px + `::after` 占位。

### 为什么 round10 测不成（U10-70 blocked）——测量缺陷，不是产品缺陷

round10 rerun 记录为 `{"dock":true,"dockTop":666,"contentBottom":null,"clearance":null,"scroller":null}`，三层原因：

1. **时点错**：在「下一页 → 上一页」点击后立即测量，此刻目录处于「正在读取数据目录…」骨架态（`DataPage.tsx:189` 的 `role="status"` 替换表格），既无 tbody 也无 `[data-metaontoos-scroll]` → 测点自毁。round11 先等读取态结束（轮询 `!loading && rows>0`）再测，并补测首屏与第 2 页。
2. **测点定义错**：round10 以滚动容器 `getBoundingClientRect().bottom` 当内容底边；数据目录用 `::after` 预留 178px 占位（`data.css:11`），容器底边落在占位块之下，于是「容器底边→composer」恒剩 24px，与内容是否受压无关。round11 改测**最后一个真实子元素 bottom**（`.moo-dc-panel.moo-dc-catalog`）；round10 的 24 在 round11 记作 `mainClearance`——24 是容器边缘间距，218 才是内容 clearance。
3. **环境叠加**：round10 当窗口三路并发，宿主外壳 `/assets/index-*.js`、`/plugins/??…` 出现 503，落地耗时被放大（整轮 275s → 本轮 126s）。

## 2. 各检查结果（主产物 `5bf24a43`）

| ID | 级别 | 结果 | 关键证据 |
| --- | --- | --- | --- |
| U11-01 | P0 | pass | dev-login 后 `/workbench`：`data-metaontoos-main=HOME`、`data-testid=platform-home` 命中、bodyLen 187、无「选择工作区」聊天壳、无插件加载残留 |
| U11-11 | P0 | pass | `/workbench/ontology/model` → 本体中心落地（`main=null` 属其设计，`.ontology-model-landing` 命中），bodyLen 1976 |
| U11-12 | P0 | pass | 数据中心 `main=DATA`，bodyLen 4064 |
| U11-13 | P0 | pass | AI 中心 `main=AI`，bodyLen 1804 |
| U11-14 | P0 | pass | 应用中心 `main=APP`，bodyLen 1103 |
| U11-15 | P0 | pass | 共享配置 `main=SHARED`，bodyLen 3297 |
| U11-16 | P3 | **fail** | 五深链最终 `pathname` 全为 `/workbench`（`search` 空）：内容正确但 URL 被客户端归一化，刷新/分享无法定位 |
| U11-17 | P2 | **fail** | 首屏可读：ONTO **45773ms**，DATA 4541 / AI 4882 / APP 4176 / SHARED 4422；历史 3 次 45434–45654ms，round10 46706ms → 稳定复现的真实慢路径 |
| U11-21 | P1 | pass | 见到「正在读取数据目录…」并在 3112ms 内结束；25 行/页、共 148 份；表头含「业务关联」；图例可见；无 alert；页大小「25 份」 |
| U11-22a | P1 | pass | 第 1/6 → 第 2/6（1295ms）；首行「演示设备台账」→「采购订单明细」 |
| U11-22b | P1 | pass | 第 2/6 → 第 1/6（1079ms）；首行恢复「演示设备台账」；首页「上一页」禁用 |
| U11-70 | P1 | pass | 首屏底部 clearance 218px（§1） |
| U11-70b | P1 | pass | 第 2 页 218px、往返后 218px；滚动区仍为 `.moo-data-page` |
| U11-71 | P1 | pass | 应用中心 clearance 542px |
| U11-80 | P1 | pass | HEAD `5bf24a43` == instance `5bf24a43`，startedAt `2026-11-30T10:16:34Z`，diff 为空 |
| U11-81 | P1 | pass | `/metaontoos-platform/shared-api/history?limit=5` → 200；`?limit=abc` → 400「请求路径无效。」 |
| U11-82 | P2 | **fail** | 「dsh 功能开关」可打开「版本与更新」，读到 `当前运行版本 v0.2.3-alpha.2`；但 UI 内**没有任何平台 git SHA 标签** |
| U11-90 | P1 | pass | console.error 0、pageerror 0、`/metaontoos-platform/*` 4xx/5xx 0、network loadFailed 0；唯一 HTTP≥400 是探针故意的 `limit=abc→400` |

## 3. 与 round10 对照

| 项 | round10 rerun | round11 | 判定 |
| --- | --- | --- | --- |
| 数据目录底部 | U10-70 **blocked**（contentBottom/scroller 皆 null） | U11-70 / U11-70b **pass，218px** | **已补齐；遮挡不成立** |
| 应用中心底部 | U10-71 pass，24（容器边缘口径） | U11-71 pass，542（内容口径）；同屏 `mainClearance` 仍 24 | 口径不同，结论一致 |
| 版本一致性 | U10-80 **fail**（记录 ede4f620 ≠ HEAD fd575641） | U11-80 **pass**（运行 == HEAD `5bf24a43`） | 已消除 |
| 宿主参数白名单 | U10-81 pass | U11-81 pass | 维持 |
| UI 可读版本标签 | U10-82 **fail**（无 git SHA） | U11-82 **fail**（复现） | **遗留 P2** |
| 深链 URL 保持 | U10-16 **fail**（全归一化） | U11-16 **fail**（复现） | **遗留 P3，非回归** |
| 深链落地耗时 | 本体 46706ms（三路并发） | 本体 45434–45773ms（单路 4 次） | **新列 U11-17 P2 性能问题** |
| 整轮耗时 | 274856ms | 125487–128061ms（6da0c0a2 三次）/ 125856ms（5bf24a43） | 单路基线干净得多 |

## 4. 四次运行留档（可复现性）

| 运行 | 运行版本 | startedAt | 整轮 | ONTO 首屏 | clearance |
| --- | --- | --- | --- | --- | --- |
| run1 | 6da0c0a2 | 07:38:31Z | 178224ms | 45654ms | 218/218/218/542 |
| run2 | 6da0c0a2 | 07:38:31Z | 125487ms | 45602ms | 同上 |
| run3 | 6da0c0a2 | 07:38:31Z | 128061ms | 45434ms | 同上 |
| 主产物 | 5bf24a43 | 10:16:34Z | 125856ms | 45773ms | 同上 |

run1 曾对 ONTO 误触发一次 5s 重试（脚本把「无 `data-metaontoos-main`」当瞬态；ONTO 落地页本就不设该属性），run2 起修正判据，后续 `navRetries=0`。四轮均未出现 503。

## 5. 遗留、边界与工作树状态

- **U11-17（P2，性能）**：本体中心深链首屏 ~45.5s（其余中心 ~4.4s），单路窗口与 round10 三路并发几乎一致 → 非并发抖动。需定位内核对账/快照加载是否阻塞首屏。本次仅验收。
- **U11-82（P2，可观测性）**：共享配置与运行记录只暴露 DSH 运行时版本（v0.2.3-alpha.2），不暴露平台 revision；建议在「版本与更新」或「变更记录」增加 `runningRevision/currentRevision` 与 startedAt。
- **U11-16（P3，可用性）**：五深链 URL 被归一化回 `/workbench`，刷新/分享无法复现位置；内容渲染正确，不构成功能故障。
- **并发工作树改动（非本 agent 产出，未回滚、未提交）**：`integrations/dsh-workbench/src/personal-runtime-gateway.mjs`（+9/−2，18:15:17）与其测试（+10，18:15:31）未提交；另有未跟踪目录 `round2/`。`5bf24a43` 那次运行发生在这些改动之后、实例重启之后，`instance.json` 只记录 git revision，**无法证明运行进程是否包含这 9 行未提交改动**；反向也无证据说明它影响了 UI 结论（四次 clearance 完全一致）。
- 边界：Chrome headless、单视口 1440×820、单页签；未覆盖窄屏/缩放、真实多用户会话、键盘焦点链。
- 产物：`agent-ui11.json`（checks / measurements / revision / 原始日志）、`screens-ui11/` 12 张截图、`agent-ui11.run1.json`、`agent-ui11.run2.json`、`agent-ui11.run3-6da0c0a2.json`。
