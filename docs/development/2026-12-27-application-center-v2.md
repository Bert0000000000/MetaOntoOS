# 应用中心 2.0：多本体动作绑定、直达运行台与本地验收

日期：2026-12-27（最近验证：2026-12-27 15:07，本机）

范围：MetaOntoOS 应用中心「我的应用」、应用运行台与官方 dsh 工作台入口

状态：**已修复（本地验证通过，待生产验证）**。本轮未部署；以下通过项只代表本机固定实例、真实 PostgreSQL 定向用例与本地浏览器验收，不代表远程 CI 或生产通过。

## 1. 交付结论

自建应用从“一个应用只能承载一个本体动作”补齐为“一个应用可编排多个正式本体动作”：

- 一个应用可绑定 1–6 个正式动作，每个绑定都有对象、对象版本、动作和流程；发布时逐个解析并冻结提供方、动作定义与表单约束。
- 工坊可添加/移除动作绑定，自动生成对应页面、表单与动作入口；页面、表头、字段、动作和运行中提交都只使用当前页面绑定的对象与动作。
- 运行台按页面切换动作能力，读取对应已发布对象的数据；切换时取消旧读取/提交结果对当前界面的影响，非法或过期的绑定请求仍在后端被拒绝。
- 运行会话仍是应用级、账号级持久化；刷新时恢复同一运行会话及最后提案，并按提案原始动作绑定直接回到所属页面。
- 已发布应用可复制直达链接；在新浏览器会话或宿主剥离了 `panel` 参数后，仍能从 URL 打开对应应用中心的运行台。
- 原有 v1 单动作草稿、发布与运行兼容保留；既有 `0047_application_runs.sql` 继续承载运行记录，本轮新增 `0048_application_versions.sql`（已登记 `backend/migrations/manifest.json` 并带手动回滚说明）。
- 每次发布在同一事务内写入不可变的 `metaontoos_application.versions` 版本记录：版本号单调递增，保存完整发布快照、定义摘要、修订号和提供方；运行时数据库角色仅可 `SELECT/INSERT`，并按工作区 RLS 隔离。只读版本接口可列出版本摘要、读取完整版本快照。
- 新运行在启动时固定 `appVersion/appRevision/appDefinition`，并返回 `appSnapshot`；运行台以该启动快照展示对象、页面、表单与事件规则。后续再发布或退休不改变已打开会话，新运行固定到最新已用版本，历史运行仍读取原版本证据；没有版本记录的旧发布在首次启动时懒快照为 v1，旧运行兼容读取并在定义不一致时失败关闭。

## 2. 实现说明

### 2.1 契约与后端

- `frontend/packages/workbench/src/contracts/application.mjs`、`application.d.mts`：新增 `ApplicationBuilderV2`（`version: 2`、`bindings[]`）。约束绑定数量、唯一动作元组、页面绑定引用、表单所属对象/动作、页面事件绑定及每个绑定至少有一页一动作；顶层动作元组必须与第一绑定一致。`ApplicationApp` 响应类型保留 `publishedVersion`、`publishedBindings`（若存在）供只读恢复/诊断。
- `application-response.mjs`、`application-response.d.mts` 与 `http-application-service.ts`：补齐版本列表/版本读取与运行启动快照的响应校验和类型化服务；`application-versions.test.mjs` 断言版本号必须是正安全整数、摘要列表按版本降序且无重复、版本实体的应用/版本必须自洽，以及 `ApplicationRunView.appSnapshot` 只能来自该运行固定的版本。
- `backend/src/application/repository.ts`、`controller.ts`：`publish` 对每个绑定独立解析提供方、对象版本、动作及表单字段/参数，全部一致才发布；以聚合摘要固化多绑定定义，任一绑定漂移使整个应用过期。发布在同一事务内更新应用并写入不可变版本（`appVersion` 清理旧运行后不提供给运行的新定义）；`GET /application-api/apps/:id/versions` 与 `GET /application-api/apps/:id/versions/:version` 为只读版本证据接口，读取仍需授权，版本与应用不匹配按不存在处理。运行启动对同一应用/账号串行化并固定启动版本，事件规则从该版本快照读取；旧发布懒快照 v1，旧运行仅在没有版本号时回退当前应用但必须仍匹配原定义摘要。真实提案创建按所选绑定校验发布定义；只读/执行仍走既有正式能力与人工确认回执链路，不新增直写路径。
- `backend/tests/application-domain.test.ts`、`application-multi-action.test.ts`、`application-runtime.test.ts`：覆盖多绑定发布、任一绑定可用、未绑定选择拒绝、任一绑定漂移全应用过期及恢复、跨绑定字段/表单/弱化必填入参拒绝、存储定义篡改拒绝；真实 PostgreSQL 运行时用例覆盖版本 1 不可变/读取权限与契约、运行会话原子创建/重启续接/不会出现第二活动会话、账号隔离与分页、非法访问拒绝、事件规则与提案绑定、旧事件截断到 100 条但累计仍增长、跨再发布与退休固定启动版本、旧发布懒快照 v1 与旧运行兼容。

### 2.2 工坊与预览

- `ApplicationAuthoringPanel.tsx`：保留主绑定选择用于初始元组，增加第二个起动作绑定的增删；新增页面、表单、动作入口各自跟随绑定，预览按当前页面绑定解析正式对象/动作。
- `ApplicationPreview.tsx`：接收当前绑定解析器，预览不混用其他绑定的对象/动作定义。
- 新页面、表单、动作入口的 ID 由草稿内已有集合生成；保存与发布仍经原草稿/发布接口。

### 2.3 运行台

- `ApplicationRuntime.tsx`：启动读取 `run.appSnapshot` 作为页面、表单、动作绑定与事件规则的固定来源，页头展示固定版本并提示后续发布不会改写当前会话；若旧运行没有版本快照则如实显示兼容边界。按 `page.bindingId` 解析当前绑定，版本/流程/动作/表单/数据表与能力请求都使用该绑定；每次读取带绑定 key 与请求序号，旧响应不得落到新页面。切换不同绑定会清理选择、表单、内嵌提案和旧能力，旧会话内提案仍由持久化事件轨迹保留。
- 提交/确认/执行/补偿只对所属绑定生效，幂等键由提案与修订生成；补偿仍走正式回收链路。页面事件效果按绑定作用域生效，避免旧绑定事件刷新当前绑定。
- 应用打开读取采用 `claimRuntimeOpen` + `planRuntimeBootRead`：同一运行在页面生命周期只记一次 `app-open`；重挂载抑制重复事件时，仍显式读取当前表格一次；真正刷新页面会重新记录打开事件。启动恢复提案时切回其所属绑定和页面。
- `ApplicationRuntime` 的读取、能力、查询、提案状态更新以 `seq`/ref 守卫；切换动作时若提交/提案操作进行中则拒绝切换。

### 2.4 入口与直达链接

- 新增 `frontend/packages/workbench/src/contracts/application-link.mjs` 与 `application-link.d.mts`：仅接受合规 UUID 的 `app` 查询参数；生成直达链接明确指向应用中心并移除旧 hash/query；复制优先 Clipboard API，失败用受控文本框回退，失败不伪装成功；退出直达运行只移除运行标记，保留其他查询参数。
- `integrations/dsh-workbench/src/workbench-deep-link.mjs`：`panelForWorkbenchEntry` 在有运行恢复标记或存在合规 `app` 参数时把根入口解析到应用中心；显式其他面板优先；路径与参数仍走白名单。
- `ApplicationCenter.tsx` / `ApplicationRuntime.tsx`：直达 URL 的应用优先于会话记忆，必须从服务端读回已发布且带可运行工坊定义的应用才进入；应用不存在/不可运行/请求失败会清掉 URL 标记并给出诚实提示，不把未发布草稿加载成运行台。已发布应用卡片与运行台均提供“复制运行直达链接”。
- `AppPage.tsx`：合法直达链接初始切到“我的应用”；退出运行或返回应用列表清理 URL 运行标记。

### 2.5 不可变发布版本与运行态快照

- `0048_application_versions.sql` 新建 `metaontoos_application.versions(workspace_id, app_id, version, record)`，主键 `(workspace_id, app_id, version)`，记录整体保存最终发布应用快照；启用并强制 RLS，运行时角色只获 `SELECT, INSERT`，无更新/删除权限。迁移为仅新增且可手动回滚；本轮已在本地固定 PostgreSQL 通过 `npm run test:db --prefix backend` 验证，未做生产迁移演练。
- 发布版本的 `definition` 仍是规范化发布定义摘要，并同时保存 `definitionVersion`（配方/契约版本）；`appSnapshot` 与应用/版本/摘要必须自洽。版本摘要只暴露元数据，完整快照仅在单版本读取或运行启动/读取的固定 `appSnapshot` 中返回，且只向已授权同工作区读取者返回。
- 发布时版本号取 `max(existing publishedVersion, max(versions.version)) + 1`，写入版本与应用发布状态在同一事务完成，因此已发布应用不会出现没有版本的可见窗口；应用退役不改动历史版本记录。新会话读取当前发布版本并要求其摘要仍匹配；已固定运行的事件规则读取固定版本快照，不读取可变应用行，即使应用随后退役也能继续已启动的只读/事件行为，但正式提案确认/执行仍受权威能力门禁约束。

## 3. 本地验证

证据目录：`verification/application-studio-20261227/`。浏览器验收使用 Chromium/Playwright，与上一轮相同，**内核/查询/应用服务响应是浏览器侧路由拦截的 fixture**，证明真实工作台 UI、请求载荷和状态转换；真实数据库持久化、权限与多绑定约束由后端定向用例证明。没有声称浏览器到真实后端的端到端链路。

| 检查 | 命令（工作目录） | 结果 |
| --- | --- | --- |
| 后端类型检查 | `npm run typecheck --prefix backend` | 退出码 0；无错误 |
| 前端工作台类型检查与构建 | `npm run typecheck --prefix frontend/packages/workbench`；`npm run build --prefix frontend` | 均退出码 0 |
| 宿主类型检查与构建 | `npm run typecheck --prefix integrations/dsh-workbench`；`npm run build --prefix integrations/dsh-workbench`；`npm run build:platform --prefix integrations/dsh-workbench` | 均退出码 0 |
| 前端工作台全量测试 | `npm test --prefix frontend/packages/workbench` | 退出码 0；988 项，988 通过，0 失败，0 跳过 |
| 真实 PostgreSQL 应用定向测试 | 在 `backend/` 下设置 `METAONTOOS_ACCEPTANCE_MUTATIONS=true` 后执行 `tsx --test --test-concurrency=1 tests/application-domain.test.ts tests/application-multi-action.test.ts tests/application-runtime.test.ts` | 退出码 0；27 项，27 通过，0 失败，0 跳过 |
| 真实 PostgreSQL 应用域测试集 | `npm run test:db --prefix backend`（带上述 opt-in） | 退出码 0；242 项，238 通过，4 跳过，0 失败；跳过项不计通过。**勘误（2026-12-28 审核修复）**：交付时 `test:db` 脚本清单实际既未包含 `application-runtime.test.ts` 也未包含 `application-multi-action.test.ts`；两套件已于 2026-12-28 加入 `test:db` 并通过完整执行，详见 `2026-12-28-application-audit-fixes.md` |
| 浏览器 E2E | `node verification/application-studio-20261227/e2e.mjs`（固定实例已构建并重启） | 退出码 0；22 个 STEP 全部 PASS，`e2e-result.json` 为 `ok: true`；页面异常 0、相关 console error 0；25 条持久化触发规则快照、20 次查询请求 |
| 合并质量门禁 | `node scripts/quality-gate.mjs` | 退出码 0；29/29 |

浏览器 22 步覆盖：进入“我的应用”→选正式动作→编辑标题/字段/事件→添加发票动作绑定并生成第二页（v2）→保存草稿→发布冻结→打开运行台与 `app-open` 自动刷新→选择记录/提交提案→人工确认→显式执行→显式补偿→刷新恢复同一运行→返回关闭并重开只读历史→切到发票页面只读取发票绑定→提交发票提案→对发票提案确认/执行/补偿→刷新按发票绑定恢复→清会话标记后用复制链接进运行台、宿主剥 `panel` 后刷新恢复→**模拟再次发布为 v2：刷新活动 v1 会话仍显示 v1 页面/规则且无 v2 提示，关闭重开后新运行固定 v2，再查看历史仍保留 v1 版本证据**→检查浏览器错误。断言含：无直接写、参数只来自动作入参、绑定字段不可手改、待确认提案回执展示、人工确认后才执行、执行/补偿读回、刷新恢复、退出关闭/重开新会话、历史只读不重放规则、发布定义冻结、直达链接新会话恢复、表格读取只对应当前绑定、`pinnedRunKeepsSnapshotAfterRepublish`、`newRunUsesLatestPublishedVersion`、`historicalRunStillReadsV1Snapshot`。证据截图包含 `e2e-runtime-v2-invoice-restored.png`、`e2e-runtime-v2-direct-link-restored.png`、`e2e-v2-invoices-binding.png`、`e2e-runtime-pinned-v1-after-v2-publish.png`、`e2e-runtime-new-run-pinned-v2.png` 等。

版本场景的真实发布增幅、事务完成性与历史固定由后端真实 PostgreSQL 定向用例验证；浏览器侧没有“修改已发布应用”的正式 UI/API 编辑通道，因此按现有服务契约在页面路由夹具中生成下一版本（应用修订 +1、新版本记录、v2 快照），再验证真实运行台状态与请求边界。该发布夹具不等于真实后端集成验证，未将其写成端到端直连。

### 3.1 未通过 / 未验证（不计入通过）

- `npm test --prefix backend`（带 `METAONTOOS_ACCEPTANCE_MUTATIONS=true`）：退出码 1；716 项，702 通过，**2 失败**，12 跳过。失败为原生凭据两项 `Dedicated acceptance database required`，本机固定数据库不是专用验收库；除环境边界外未声称后端全量绿。
- `npm test --prefix integrations/dsh-workbench`：退出码 1；756 项，745 通过，**2 失败**，9 跳过。仅 `build-reproducibility.test.mjs:45` 与 `:50` 的两个真实构建便携性用例失败：临时 checkout 中 esbuild 访问 `...\integrations\dsh-workbench\.local\platform\plugin\client.js` 报 `Access is denied.`，是既有 Windows 环境边界；定向工作台深链/宿主测试已单独通过（12/12）。
- 全源测试（CI Source 步骤的 glob 集合）：退出码 1；2186 项，2174 通过，**3 失败**，9 跳过。除上述两个宿主临时构建用例外，`scripts/tests/ontology-storage-runtime.test.mjs:106` 的 Windows 私有目录/回执 ACL 测试因环境 ACL 表示串差异失败；不声称全量源测试绿。
- 远程 GitHub Actions、生产发布与生产数据库操作：**未触发/未验证**。

## 4. RSI 复盘：本轮已发生错误与防复发措施

本轮最直接的重复风险在运行时挂载生命周期：上一轮台账 `APP-RUNTIME-DUPLICATE-OPEN` 已用 `claimRuntimeOpen` 抑制同一运行重复 `app-open`，但抑制事件后，重挂载的启动流程曾只依赖被抑制的事件规则加载表格，导致身份水合/StrictMode 再次挂载时表格为空或恢复回第一页。修复不是撤销幂等，而是把“是否记录打开”和“是否读取本次挂载的表格”拆开（`planRuntimeBootRead`）；先新增独立回归测试得到红（`remount-read-red.log`：`planRuntimeBootRead is not a function`），实现后同一命令 6/6 绿（`remount-read-green.log`），并由浏览器 E2E 刷新恢复步骤验证实际界面。

其他本轮发现与处置：

- 直达链接此前依赖会话存储的运行恢复标记，复制给新浏览器会话时无法可靠落到目标应用。本轮补齐共享链接契约、宿主入口解析和中心直达控制；回归测试首次运行即通过（属于新能力补齐，没有可如实声称的“实现前红”证据）。
- 新增 JS 契约 `application-link.mjs` 时漏加 TS 声明，工作台类型检查报 TS7016；补充 `application-link.d.mts` 后类型检查通过。后续新增可导入 `.mjs` 契约必须同轮补 `.d.mts` 并跑类型检查。
- `backend/tests/application.test.ts` 的 RLS 对象表断言仍只列 4 张表，而既有迁移 0047 已新增 `runs`；验证真实数据库前同步预期清单为 5 张（`apps/audit/proposals/receipts/runs`）。**勘误（2026-12-28）**：迁移 0048 新增 `versions` 后测试已断言 6 张表（`apps/audit/proposals/receipts/runs/versions`），此前台账仍写 5 张已修正。这是迁移后既有基线的维护，不是用改断言掩盖实现失败；多动作发布与运行隔离另有独立测试覆盖。
- 运行台修复“同运行重挂载不重复打开、但固定版本后仍要读当前表格”的组合边界：重挂载抑制 `app-open` 与按固定版本重新读取表格是两个独立条件；新增固定版本和重新发布场景后，回归仍须同时验证事件只记一次、数据仍读一次、且页面/规则来自启动版本。旧运行的兼容显示不伪装成固定版本。
- 版本 E2E 夹具最初在字段定位/版本标题断言上与实际表单和发布后缀不一致，导致测试失败；核对真实契约后修夹具，不改产品断言或后端实现。版本固定由真实 PostgreSQL 定向测试与浏览器界面状态共同证明，两者边界在文档中分列。
- 新增可导入的版本响应契约/服务与 `ApplicationRunView` 类型时同步补齐 `.d.mts`，本轮工作台 typecheck 通过；与上一轮 `APP-LINK-CONTRACT-DTS-MISSING` 同类风险保持防线。

已登记台账行（见 `docs/quality/recurrence-register.md`）：

- `APP-RUNTIME-REMOUNT-NO-READ`：重挂载抑制重复事件后缺少显式表格读取。
- `APP-DIRECT-LINK-FRESH-SESSION`：直达链接新会话不可达。
- `APP-LINK-CONTRACT-DTS-MISSING`：新契约缺少类型声明。
- `APP-RLS-RUNS-BASELINE`：迁移后的表基线陈旧。
- `APP-VERSION-IMMUTABLE-RUN-PIN`：无版本快照时重发布会让运行态/历史证据漂移；新增不可变发布版本、固定启动快照、只读版本接口与兼容懒快照，并补真实数据库与浏览器验收。

同类检查清单已追加到 `docs/quality/recurrence-prevention.md` 第 6.2 节：同运行重挂载必须同时验证“事件只记一次 + 数据仍读一次”；切换绑定/页面后用旧响应不得污染新状态；发布冻结定义必须按每个绑定独立校验且任一漂移整体失效；发布版本必须同事务不可变落盘、运行固定启动快照，旧会话/新会话/历史分别验证；直达链接清会话与宿主剥离参数各验一次；新增可导入契约检查同目录 `.d.mts`；迁移增加表后核对旧测试中的硬编码 schema 清单。环境失败（专用库缺失、Windows 临时目录 esbuild 权限、ACL 表示差异）保持“未验证/环境失败”，不降级成通过。

## 5. 范围边界与后续

- 已完成：多绑定草稿/发布/只读恢复、工坊添加绑定、运行按页切换与提交确认执行补偿、刷新恢复所属绑定、复制直达与宿主根入口解析、不可变发布版本（事务内递增版本、只读历史版本与启动固定 `appSnapshot`、旧发布懒 v1）、真实数据库定向回归、浏览器验收。
- 未扩展为本轮必需：版本历史管理/对比页面（后端只读版本接口与响应契约已提供；运行台显示固定版本与历史运行版本）、字段级权限矩阵、多应用模板、应用中心之外的新独立 URL 路由、生产发布与生产迁移演练。
- 未验证：远程 CI、生产部署、真实浏览器直连真实后端（本地浏览器验收是拦截服务响应）。
