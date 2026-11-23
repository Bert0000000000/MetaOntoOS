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
