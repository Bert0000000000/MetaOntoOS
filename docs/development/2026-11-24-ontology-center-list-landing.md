# 本体中心：默认落地本体列表 + 列表可信度收敛

日期：2026-11-24
分支：main
提交：`6cad2697`（落列表）、`011ba8a9`（dsh 0.2.3 契约适配）、`a91331fc`（列表可信度与筛选）

## 1 目标

1. 点「本体中心」直接落到**本体列表**，不再先落「本体工作台」落地页。
2. 编辑区不再出现 `local-ontology / 22` 这类模型标识与版本号拼成的层级标题。
3. 修复升级 dsh 0.2.3 后个人运行时无法激活、页面 503 的问题。
4. 收敛列表本身的正确性与可用性（生效版本、排序、筛选、空状态）。

## 2 落地列表

- `OntologyModelWorkspace.tsx`：无 `initialObjectId` 时不再自动打开模型，直接渲染 `<section className="ontology-model-landing" aria-label="本体列表">`；删除旧落地页的介绍文案、图标与新建版本弹窗。
- `ModelVersionDirectory.tsx` 增加 `groupByOntology` / `heading`，中心列表按 `modelId` 分组，一个本体一行。
- `OntologyWorkbenchEditor.tsx`：编辑区 header 由 `{modelId} / {version}` 改为 `版本 {version} · {状态} · 修订 {revision}`，`OntologyWorkbenchEditor.tsx:273` 的 `本体工作台` 标题保留（它属于打开某个本体后的编辑页，不是落地页）。
- `ObjectDirectoryPage.tsx`：移除对象目录里的「上传文档识别」按钮与 `onRecognition`，入口统一到列表页。

## 3 列表正确性

原实现每组建取 `items.find(isWorkspaceActive) ?? items[0]`，页面只含草稿或旧版本时仍写「当前生效」，且「打开本体」跟随这个错选。

现在 `effectiveVersion()` 依次解析：工作区绑定的 `workspaceActive` → 内核该 `modelId` 的 `active` → 最新已发布修订 → 最新草稿，并如实标注 `当前生效` / `最近发布` / `仅草稿`；行按钮与版本卡片的 `aria-current` 指向同一个版本。

同时：

- 排序稳定：工作区本体置顶、其余按名称、组内按修订倒序。
- 名称筛选（`ontology-filter`）带「匹配 X / 共 Y 个本体」与清除筛选；空目录与无匹配各有可执行引导。
- 分页按版本统计，跨页时提示同一本体其他版本可能在后续页。
- 中心容器无障碍名从「本体模型工作区容器」改为「本体中心」。

## 4 dsh 0.2.3 适配（为什么页面一度 503）

升级到 `@deepseek-ai/dsh` 0.2.3-alpha.2 / cordis 4.2 后：

- `ctx.root` 被移除，根上下文改为 `Symbol.for('cordis.root')` → 新增 `integrations/dsh-workbench/src/context-root.mjs`，替换 6 处 `ctx.root`。
- `connection` 服务不再有 `requestRejection` / `authenticatedUrl` → 新增 `src/connection-compat.mjs`，在官方 API 缺席时把 `connection.admit(request)` 与 `webserver/entry-url` 事件桥接回旧语义面（约 20 处调用点不改）。
- 官方 `dsh-host-webserver` 的 `authorize` 对 required 路由默认拒绝（503 `authentication unavailable`）→ 在 `createAccountWebServerClass` 里覆写：只有 `authPolicy === 'deny'` 才拒绝，准入继续由 `NativeAccountGate` 负责。
- 个人运行时镜像只烘焙白名单文件，`context-root.mjs` / `connection-compat.mjs` 必须加入 `scripts/build-personal-runtime.mjs` 的 `sources`，否则容器内 import 失败；`build-reproducibility.test.mjs` 同步断言。
- `personal-runtime/host.mjs` 原先把启动失败直接 `process.exit(1)` 并只打印一行，已改为打印错误并把堆栈写入容器内 `/run/dsh/admission-error.log`，本次真因（`ctx.connection.authenticatedUrl is not a function`）即由此暴露。

## 5 验证

- `node --test frontend/packages/workbench/tests/*.test.mjs`：712 项全通过。
- `npm run typecheck --prefix frontend`、`--prefix integrations/dsh-workbench`：0 error。
- `node scripts/quality-gate.mjs`：18 项，通过 17、警告 1（REL-03 文档同步，即本文件）、失败 0。
- 固定实例：`npm run dev:restart` 后 `platformRunning/apiRunning = true`；登录 `POST /metaontoos-platform/auth/login` 200，`GET /workbench` **200 / 50319 字节**（修复前为 503）。
- 产物一致性：镜像内 `/opt/metaontoos/client.js` 与 `integrations/dsh-workbench/.local/development/plugin/client.js` sha256 同为 `2099a77d8484d13b8e8bc376540d6b3e182ad21ae718bbebf477c54cf65127fd`，bundle 含 `ontology-filter` / `model-directory-search` / `model-directory-clear`。
- 真实数据（`GET /metaontoos-platform/ontology-kernel-api/models?page=1&pageSize=50`，需 `x-metaontoos-account-match` 头）：`local-ontology v22 r23 published active workspaceActive`、`local-ontology vauto-23 r23 draft`、`本地初始化验收_20261026 v1 r2 published` —— 正好覆盖「当前生效 / 仅草稿 / 最近发布」三种标注。

## 6 边界与遗留

- 运行时容器内代码在镜像构建时烘焙，前端改动必须 `dev:restart` 才生效；手工拷贝 `client.js` 会被 `src/static.mjs:31` 的 sha256 校验拒绝。
- 被中断的 `dev:restart` 会留下两处锁：`D:/Hermes/Runtime/MetaOntoOS/development/command.lock` 与仓库根 `.local/personal-runtime-build.lock`（内含陈旧 pid），下次启动报 `Another development command is running` / `Another personal runtime image build owns the build lock.`，需确认无对应进程后删除。
- 本体列表标题仍只显示 `modelId`：契约 `ModelDirectoryItem` 没有显示名字段，要显示中文名需先扩契约。
- 本机 `integrations/dsh-workbench/.local/` 下积累 200+ 个历史 `development-build-*` 目录，未在本次清理。
- 未在真实浏览器目视确认（自动化会话拿不到登录态页面），以登录后 HTTP 200 + 产物 sha256 比对作为替代证据。

## 7 首页改为本体对象级（同日后续迭代）

用户的第二轮要求："这个本体和本体对象是一个层次的。不是现有本体，进入后再有本体对象。" 即首页每一行应当就是**本体对象**本身，不应先列 `local-ontology`、`本地初始化验收_20261026` 这类模型容器再点进去。

改动：

- 新增 `frontend/packages/workbench/src/features/ontology/kernel/ObjectTypeDirectory.tsx`：从 `service.activeModel()`（后端 `GET /api/ontology/kernel/models/active`，按绑定工作区读取生效版本）取快照，一行一个 `ObjectType`，显示名称、标识、`N 个属性 · M 条关系`（关系数=角色里引用该对象的关系统数）；名称筛选 `object-filter` 带「匹配 X / 共 Y 个本体对象」与清除筛选；空版本与无匹配各有引导。排序用 `Intl.Collator('zh-Hans')`，因此中文名按拼音稳定排序。
- `OntologyModelWorkspace.tsx`：首页主体从版本目录换成对象目录；点某行 → `openObject(key, objectId)` 记录 `pendingObjectId` 后 `session.open(key)`，编辑器以该对象为初始选中项（`initialObjectId={pendingObjectId??initialObjectId}`）。版本目录改为仅在显式「本体版本」入口出现，首页不再同时出现"容器"与"对象"两层；hero 按钮收敛为「上传文档识别 / 新建本体」（版本视图才追加「返回本体列表」），「本体版本」「刷新」只保留在对象列表头部。
- 测试：`model-workspace-components.test.mjs` 用三条新用例替换原落地页用例（对象行来自生效版本且点击带出对应对象、行=对象本身且带计数/筛选/版本入口、生效快照只读一次且对象与版本不同屏）；`model-workspace-editor.test.mjs` 的错误呈现用例改读对象目录；`model-workspace-component-driver.mjs` 导出串补 `ObjectTypeDirectory`。

验证（真实数据：生效版本 22 · 修订 23 · 33 个本体对象）：

- `node --test frontend/packages/workbench/tests/*.test.mjs`：713 项全通过；`npm run typecheck --prefix frontend` 0 error。
- `npm run dev:restart` 后 `platformRunning/apiRunning = true`，镜像 digest `71545806…`、clientSha `72d621f7…`。
- 自助登录（`admin@metaontoos.com`）+ Playwright 截图 `verification-shots/11-object-landing.png`：首页标题「本体列表」，33 行对象（采购订单明细、采购订单主体、仓库、产成品…），页头「生效版本 22 · 修订 23 · 共 33 个本体对象」，**不含** `local-ontology` / `本地初始化验收_20261026`，也不含 `local-ontology / 22` 层级与旧落地页文案。

边界：

- 对象标识形如 `object:poc:purchase-order-line`（内核契约的对象 id），列表同时展示它与中文名，便于回填到数据侧映射。
- 生效版本由后端按绑定工作区解析；若某工作区未绑定生效版本，`/models/active` 返回 404，前端按"暂无生效版本"空态呈现，不会回退到别的模型容器。

## 8 不再保留"本体版本"层级（同日第三轮）

用户第三轮要求："本体中心里，上面的本体版本点击后，不应该显示 `local-ontology` 等这些版本。都说了。这些不是版本。不应该存在这个层级关系。"

结论：**版本是某个本体的修订，不是模型容器的同级列表**。因此

- 首页（`ObjectTypeDirectory`）删掉 `onOpenVersions` 与「本体版本」按钮，头部只留「刷新」；`OntologyModelWorkspace` 删除 `directoryOpen` 状态、版本目录分支与返回按钮，`h1` 固定为「本体列表」。
- 工作台（`OntologyWorkbenchEditor`）顶部动作区只留「刷新目录」，不再有「本体版本」入口。
- 「版本与发布」页（`ReleasesPage.tsx`）现在通过 `ownModelDirectory(directory, modelId)` 把内核目录裁剪成**当前本体**的记录（`heading="本体的版本记录"`、`showModelId={false}`），因此 `local-ontology` / `本地初始化验收_20261026` 不再作为可选版本出现；`ownModelDirectory` 抽到 `kernel/model-directory.ts` 便于单测（`.tsx` 不能被 node 直接加载）。
- 测试：`model-workspace-components.test.mjs` 断言首页 `dataButton(view.tree,'本体版本')===null` 且 `objectDirectory(view).props.onOpenVersions===undefined`；新增 `ownModelDirectory` 单测 + `ModelVersionDirectory` 渲染断言（只含本体的两个版本、不含其它容器名）。

验证（真实数据：生效版本 22 · 修订 23 · 33 个本体对象）：

- `node --test frontend/packages/workbench/tests/*.test.mjs`：714 项全通过；`npm run typecheck --prefix frontend` 0 error。
- `npm run dev:restart`：镜像 digest `fa4225d2…`、clientSha `b2927a11…`、imageId `sha256:6c979f6f…`。
- Playwright（`D:/Hermes/Runtime/MetaOntoOS/development/verify-object-landing.mjs`）`ok:true`：首页 `noVersionEntryOnLanding=true`；进入对象后 `noVersionEntry=true`；「版本与发布」侧栏「本体的版本记录」只列 `版本 22 · 修订 23`（已发布·当前生效）与 `版本 auto-23 · 修订 23`（草稿），`hidesModelContainers=true`（该面板不含 `local-ontology` / `本地初始化验收_20261026`）。截图 `verification-shots/13-own-versions.png`。
- 边界：页面左侧「版本与发布」表单里的「本体标识 / 版本标识」输入框仍显示当前本体的 `local-ontology / 22`——那是**正在编辑的本体身份**，不是可点选的层级。

## 9 连身份输入框与影响摘要里的模型标识一起去掉

用户看到上面那条边界后只回「去掉。」，因此这两处也一并移除：

- `ReleasesPage.tsx`：`本体标识 / 版本标识` 输入区改为仅 `!identityLocked` 时渲染。已存在的本体身份就是页面上下文，不再以输入框形式回显 `local-ontology / 22`；只有新建草稿（尚未固定标识）才需要填这两项。
- `frontend/packages/workbench/src/features/data/ModelImpactSummary.tsx`：数据中心影响摘要首项由「候选模型 `local-ontology / 22`」改为「候选版本 `22`」，不再把模型容器与版本拼成层级样式。
- 测试：`tests/model-impact-summary.test.mjs` 增加断言 `候选版本` 存在且模型标识 `supply` 不出现在摘要文本里。

验证（同一次 Playwright 运行，`ok:true`）：

- `versionFlow.hidesIdentityFields=true`（页面无 `input[name="model-id"]` / `input[name="model-version"]`，也无「本体标识 / 版本标识」文案）。
- `versionFlow.hidesImpactModelId=true`（影响摘要含「候选版本」且不含 `local-ontology`）。
- 截图 `verification-shots/13-own-versions.png`；前端测试 714/714、`typecheck` 0 error、`quality-gate` 18/18。



