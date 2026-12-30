# 2026-12-28 应用中心审核（commit 806c30e3 / merge d7004e0a）复核与修复记录

## 1. 背景与核实范围

对象为 2026-12-27 交付的多绑定应用与版本化运行（提交 `806c30e3`，当前主线合并为 `d7004e0a`）。审核报告列出 1 个 P0、2 个 P1 和若干 P2；本轮逐条在代码与测试中复现/确认后修复，不启动或重启本地固定实例，不对生产或远端 CI 做任何写操作。

## 2. 审核问题核实与处理

| 编号 | 审核结论 | 核实 | 处理与回归 |
| --- | --- | --- | --- |
| P0-1 | v1 单动作已发布应用运行台绑定解析为空，整页不可用 | **成立**。`ApplicationRuntime.tsx` 用 `page.bindingId` 查找绑定，v1 页面按契约没有 `bindingId`，`runtimeBindingsOf` 合成的 `primary` 永远匹配不到 | 新增 `runtimePageBinding`，所有查找统一走 `applicationPageBinding(app,page)`；首屏、启动快照、晚到提案恢复、切页、表单与动作过滤均支持 v1。`application-multi-binding.test.mjs` 补 v1 已发布应用 SSR 回归（修复前会出现“当前页面没有可用的正式动作绑定”，修复后可解析绑定、页头、动作和表单） |
| P1-2 | 两个新真库测试未接入 CI | **成立**。`application-multi-action.test.ts`、`application-runtime.test.ts` 都不在 `backend/package.json` 的 `test:db` 清单中 | 两者加入 `test:db`（CI 的 `npm run test:db` 直接执行）；`2026-12-27-application-center-v2.md` 同步勘误；本轮完整 `test:db` 通过 |
| P1-3 | 应用退役后无法通过 UI 恢复已固定的运行会话 | **成立**。`runStart` 在查已有 active run 之前调用 `runtimeApp` 拒绝 retired，前端刷新/重挂载会重新调用 `runStart` | 后端改为先 `appLocked`，再找同账号+应用 active run（`FOR UPDATE`）；存在则按固定快照恢复并返回（退役应用也允许恢复）；只有新建会话时才对 retired 抛 `APPLICATION_APP_RETIRED`；`runClose` 本已 `for update` 锁 run。前端 `resolveRuntimeResume` 对退役且带定义的应用探测 `runStart`：有活动会话则进入运行台，否则显示“已退役”提示且不新建运行。真库用例 `started runs keep their pinned version across definition drift and retirement` 断言退役后恢复同一 run、事件可读、关闭后新 start 仍 422 |
| P2-4 | `runStart`/`runClose` 竞态 | **成立**（理论上）。旧的 active run 查询未加锁 | `runStart` 查询 active run 加 `for update`，与 `runClose` 锁行顺序一致。未做并发压测，作为边界保留 |
| P2-5 | `appPublish` 对篡改的持久化 v2 builder 不健壮 | **成立**。`bindings: []` 会在 `multi[0]` 上抛 TypeError (500)；缺 `bindings` 会落入 v1 分支发布出无 `publishedBindings` 的 v2 应用 | 发布复检时持久化 v2 builder 必须含非空数组 `bindings`，否则统一 422 `APPLICATION_APP_BUILDER_INVALID`；真库用例新增空数组与缺字段两条篡改断言（500 不再出现） |
| P2-6 | 直达链接对“已发布但无 builder”提示不准确 | **成立**。`ApplicationCenter.tsx` 只按 `app.builder` 分支并统称“尚未发布或已退役” | 抽出并导出 `directLinkUnavailableMessage`：未发布 / 已发布但未保存可运行定义 / 已退役三态提示；新增测试锁定文案互异且准确。同时改为仅在成功打开运行台、保存/新建应用或返回画廊时清除直链参数，不可用提示期间保留 `app` 供刷新定位；切到“业务提案”页时移除直链参数 |
| P2-7 | 应用画廊固定 50 条忽略 nextCursor | **成立**。`appsList({limit:50})` 无续页 | 首屏 `appsList({limit:50})` 保存 `nextCursor`，新增“加载更多应用”按钮调用 `appsList({limit:50, after:nextCursor})` 并用 `appendUniqueApps` 去重追加；加载更多失败保留已加载卡片并展示错误 |
| P2-8 | 发布校验失败提示笼统；控制器缺 BUILDER/FORM 文案；前端按 message 而非 code 匹配；发布前无预检 | **成立** | 控制器 `APPLICATION_MESSAGES` 补齐 `APPLICATION_APP_BUILDER_INVALID` 与 `APPLICATION_APP_FORM_INVALID` 两个错误码中文文案（保留既有 `STALE` 等映射不变）；作者端 `errorText` 改读 `e.code`（保留 `e.message` 兜底）；发布前用 `bindingReadinessIssues` 预检每个绑定至少一页一动作入口，失败时显示具体缺失绑定并切到对应页签；新增测试锁定 code 映射与绑定完整性检查 |
| P2-9 | `recurrence-register.md` 中 RLS 行仍写 5 张表，实际 6 张 | **成立**。`application.test.ts` 断言 `apps/audit/proposals/receipts/runs/versions` 6 张 | 更新台账为 6 张表；2026-12-27 交付记录补勘误（test:db 当时实际两套件都未列入、RLS 为 6 张） |
| P2-10 | 版本链没有真实产品路径 | **成立且已知**。已发布应用不可编辑，`publishedVersion > 1` 只能由测试夹具或直接改库达到 | 不改实现；交付文档已声明它是防漂移底座而非用户可达的“版本历史”，本轮修复记录继续保留该边界 |
| 门禁提示 | 暂存未提交的新迁移被归一化为 M 触发 MIG-02 假失败 | 本轮未暂存任何改动，未复现，不改门禁 | 仅作为提示保留；提交后应复跑 quality-gate 复核 |

E2E 补测还修正了一个直链时序问题：`ApplicationCenter` 进入草稿、缺少定义或已退役的不可用分支时不再立即 `clearDirectRuntimeUrl()`，否则页面错误提示会在刷新或宿主重挂载后丢失；可用运行台仍按原逻辑进入，`AppPage` 切换到“业务提案”及新建/打开应用时主动清理直链参数。

## 3. 本轮改动文件

- 后端：`backend/src/application/repository.ts`、`backend/src/application/controller.ts`、`backend/package.json`
- 后端测试：`backend/tests/application-runtime.test.ts`、`backend/tests/application-multi-action.test.ts`、`backend/tests/application-domain.test.ts`
- 前端：`frontend/packages/workbench/src/features/application/ApplicationRuntime.tsx`、`ApplicationCenter.tsx`、`ApplicationAuthoringPanel.tsx`、`AppPage.tsx`、`application-builder.ts`
- 前端测试：`frontend/packages/workbench/tests/application-multi-binding.test.mjs`、新增 `application-audit-fixes.test.mjs`
- 文档：`docs/quality/recurrence-register.md`、`docs/development/2026-12-27-application-center-v2.md`、本文件
- 浏览器 E2E 验证副本：`verification/application-studio-20261228-rerun/e2e.mjs`、`e2e-result.json`、`e2e.log` 及截图

## 4. 验证证据（本轮实测）

| 检查 | 命令 | 结果 |
| --- | --- | --- |
| 后端类型检查 | `npm run typecheck --prefix backend` | 退出码 0（0 error） |
| 工作台类型检查 | `npm run typecheck --prefix frontend/packages/workbench` | 退出码 0（0 error） |
| 宿主类型检查 | `npm run typecheck --prefix integrations/dsh-workbench` | 退出码 0（0 error） |
| 后端应用纯契约单测 | `tsx --test tests/application-domain.test.ts` | 14/14 通过（退出码 0，含新增错误码翻译用例） |
| 应用三套件真库 | `METAONTOOS_ACCEPTANCE_MUTATIONS=true tsx --test --test-concurrency=1 tests/application.test.ts tests/application-multi-action.test.ts tests/application-runtime.test.ts` | **32/32 通过**（约 55s） |
| 工作台定向测试 | `node --test frontend/packages/workbench/tests/application-{multi-binding,versions,studio,deeplink,list,rendering,audit-fixes}.test.mjs` | **39/39 通过**（退出码 0，含新增 v1 SSR 与审计修复测试） |
| 真库篡改 / 退役恢复回归 | 上述 `application-multi-action.test.ts`、`application-runtime.test.ts` | 新增/调整断言全部通过 |
| 全量 `npm test --prefix backend` | 带 `METAONTOOS_ACCEPTANCE_MUTATIONS=true npm test --prefix backend` | 717 项：703 通过 / 2 失败 / 12 跳过，退出码 1；仅 `native-credentials.test.ts` 2 项缺专用验收库（见第 5 节） |
| 全量 `npm run test:db --prefix backend` | 带 `METAONTOOS_ACCEPTANCE_MUTATIONS=true npm run test:db --prefix backend` | 256 项：252 通过 / 0 失败 / 4 跳过，退出码 0（约 235s） |
| 全量工作台 / 宿主测试 | `node --test frontend/packages/workbench/tests/*.test.mjs`、`node --test integrations/dsh-workbench/test/*.test.mjs` | 工作台 992/992 通过（退出码 0，E2E 扩展后复跑）；宿主 756 项：745 通过 / 2 失败 / 9 跳过（退出码 1，临时目录写权限环境失败） |
| 前端构建 | `npm run build --prefix frontend` | 退出码 0（website Vite 构建完成） |
| 合并质量门禁 | `node scripts/quality-gate.mjs` | 29/29 通过（退出码 0，本轮最终修改后复跑） |
| 浏览器 E2E 全场景扩展（28 步） | `npm run dev:restart`（退出码 0）后 `node verification/application-studio-20261228-rerun/e2e.mjs` | **28/28 步通过**，退出码 0；页面错误 0、相关控制台错误 0；证据见 `verification/application-studio-20261228-rerun/e2e-result.json`、`e2e.log` 与截图 |

## 5. 最终门禁结果与边界

本轮最终结果（2026-12-28，本地 Windows + 本地 PostgreSQL 127.0.0.1:56422）：

- 类型检查：`backend`、`frontend/packages/workbench`、`integrations/dsh-workbench` 全部退出码 0。
- `npm test --prefix backend`（带 `METAONTOOS_ACCEPTANCE_MUTATIONS=true`）：717 tests / 703 pass / 2 fail / 12 skipped，退出码 1。2 项失败均在 `tests/native-credentials.test.ts`（第 34、101 行），报 `AssertionError [ERR_ASSERTION]: Dedicated acceptance database required`，属于环境缺专用验收库的既有失败，与本次应用中心改动无关。首次未带该环境变量时为 689/659/17 fail/13 skipped（`UUID-scope DB mutations require explicit opt-in` 等），带变量复跑后只剩上述 2 项。
- `npm run test:db --prefix backend`（带 `METAONTOOS_ACCEPTANCE_MUTATIONS=true`）：256 tests / 252 pass / 0 fail / 4 skipped，退出码 0，约 235s。应用三套件定向真库 32/32 通过。
- 工作台全量测试：992/992 通过，退出码 0（E2E 扩展后复跑）；定向应用七套件 39/39 通过。宿主全量：756 tests / 745 pass / 2 fail / 9 skipped，退出码 1（最终复跑同前）；2 项失败为 `build-reproducibility.test.ts`（`real client build is byte-identical…`、`real embedded text build is portable…`），均在 `%TEMP%` 下构建时 `esbuild` 写 `plugin\client.js` 报 `Access is denied.`。直接在真实工作区执行 `node integrations/dsh-workbench/scripts/build.mjs --platform --client-only` 退出码 0，输出 `HuntianOS client built; verified prototype snapshot 24e1cc6b2df9b3c6f38477f71976344743ac750556b3c1d3ad631cde54238061 (611 files).`。
- `npm run build --prefix frontend` 退出码 0。
- 三项类型检查、`npm run build --prefix frontend`、`node scripts/quality-gate.mjs` 在 E2E 与文档最终修改后均已复跑：全部退出码 0，质量门禁 29/29 通过、0 失败、0 警告。
- 浏览器 E2E 扩展后：`npm run dev:restart` 退出码 0，固定实例以当前工作区代码重建并启动（`dev:status`：`platformRunning=true`、`apiRunning=true`，`currentRevision=runningRevision=d7004e0a6a6e18ed3c233d2d143ae66205af4074`）；运行 `verification/application-studio-20261228-rerun/e2e.mjs` **28/28 步通过**、退出码 0。结果为 app `21ed4409-f69b-4e05-a673-557150cba0a5`、proposal `391aeec6-2a67-492c-ac45-c1498042f6b7`、events 22、historyEvents 7、queryCalls 22、persistedTriggerSnapshots 29；`e2e-result.json` 中 `ok=true`、`pageErrors=0`、`relevantConsoleErrors=0`。
- 本轮未暂存/提交任何改动；修复阶段未重启固定实例，仅在补跑 E2E 前执行 `npm run dev:restart`。未做远端 CI 或生产验证。

## 6. 未验证 / 保留边界

- 远端 CI（GitHub Actions self-hosted runner）未触发；本轮仅在本地 Windows 环境执行。
- 浏览器 E2E 28 步（Chromium/Playwright，真实浏览器）覆盖：v2 多绑定发布/提案/确认/执行/补偿/刷新恢复、v1 单动作运行台提交提案、主应用退役不影响 v1 运行、v1 应用退役后刷新恢复固定快照的活动运行、退役应用不再提供打开/直达新运行入口、复制直达链接跨会话恢复与去掉 `panel` 后刷新、草稿/缺少定义/已退役三种直链不可用提示且保留 `app` 参数、画廊加载更多失败保留当前页/重试沿用游标/去重、错误码到中文提示映射与修正后发布、删除绑定页面后的发布前预检（切页签且不调用发布接口）、版本固定与历史只读。**接口响应仍是 `page.route` 路由拦截 mock，不是真实后端直连 E2E**；后端真实持久化、行锁、事务、权限与篡改健壮性由真库测试覆盖（`application*.test.ts`），两者不互相替代。
- 生产环境未验证，未做生产迁移演练；本地固定实例在补跑 E2E 时以工作区代码重启并保持运行（`dev:status` 正常），本地测试使用 PostgreSQL 127.0.0.1:56422。
- 两项环境失败未修改测试或实现绕过：`backend/tests/native-credentials.test.ts` 2 项需专用验收数据库；宿主 `build-reproducibility.test.ts` 2 项在 DSH 沙箱 `%TEMP%` 下写文件被拒（真实工作区构建通过）。
- 版本链仍为防漂移底座，不新增用户可达的版本历史界面。
- `runStart`/`runClose` 并发竞态只增加行锁，不做并发压测。
- 暂存态迁移门禁假失败未复现、未改动。
