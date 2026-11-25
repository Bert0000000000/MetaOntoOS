# Round 1 缺陷清单（自动去重）

生成时间：2026-11-25T17:29:26.420Z

共 17 项：P0=0 P1=5 P2=10 P3=2

| ID | 严重度 | 中心 | 标题 | 交叉验证 | 来源 |
| --- | --- | --- | --- | --- | --- |
| R1-003 | P1 | platform | 知识库 3 条文档标题、来源与切片均为 U+FFFD 乱码，检索“设备”0 命中 | 否 | audit-data/KB-001 |
| R1-004 | P1 | platform | 工作台卡死在 Loading plugins…（插件与 ws 会话流 403），全部中心不可进入 | 否 | audit-data/UI-001 |
| R1-008 | P1 | platform | DSH 0.2.3-alpha.2 升级的测试迁移未完成，dsh-workbench 全量测试 31/578 失败（EXIT=1） | 否 | audit-dsh/aud-dsh-01 |
| R1-009 | P1 | platform | 个人运行时镜像 digest 已改，build-mirror 测试仍断言旧 digest，定向测试必红 | 否 | audit-dsh/aud-dsh-02 |
| R1-010 | P1 | platform | 本机运行实例与已安装依赖仍停留在 0.2.1-alpha.5，0.2.3 agentTeams 能力未被真实验证 | 否 | audit-dsh/aud-dsh-03 |
| R1-001 | P2 | platform | 草稿工作台无返回对象目录路径：Escape 后进入全屏草稿箱，关闭后仍困在编辑器，浏览器后退退出工作台到登录页 | 否 | audit-semantic/F-001 |
| R1-005 | P2 | platform | 内核 API 查询不存在的模型版本返回 200 + body null，与语义接口 404 不一致 | 否 | audit-data/ONT-001 |
| R1-006 | P2 | platform | 数据目录/语义目录读取 4.8–12.9s，UI 多次显示“无法读取/请重试” | 否 | audit-data/PERF-001 |
| R1-011 | P2 | platform | 工作树夹带 26MB+ 未跟踪生成物与 508KB 备用 lock，存在误提交风险 | 否 | audit-dsh/aud-dsh-04 |
| R1-012 | P2 | platform | 3104 业务 API 直连响应缺少安全头，与 3103 宿主代理不一致 | 否 | audit-dsh/aud-dsh-05 |
| R1-013 | P2 | platform | platform.log 无时间戳，启动期连续 13 次 lease/ensure 异常无法定序 | 否 | audit-dsh/aud-dsh-06 |
| R1-014 | P2 | platform | 个人运行时容器无 HEALTHCHECK，且日志出现明文 HTTP 与 inspector/devtools 会话 | 否 | audit-dsh/aud-dsh-07 |
| R1-015 | P2 | platform | 个人容器内模型目录刷新持续失败，静默保留旧目录 | 否 | audit-dsh/aud-dsh-08 |
| R1-016 | P2 | platform | 质量门禁 REL-03 警告：实现改动未同步 docs；Neo4j 文档端口与运行时漂移 | 否 | audit-dsh/aud-dsh-09 |
| R1-017 | P2 | platform | 测试从包根 resolve 未声明的传递依赖 @deepseek-ai/dsh-agent-team，依赖 npm hoist 生效 | 否 | audit-dsh/aud-dsh-10 |
| R1-002 | P3 | platform | 认证依赖短暂不可用时登录页只显示「正在准备登录...」，无错误提示与重试入口 | 否 | audit-semantic/F-002 |
| R1-007 | P3 | platform | 宿主代理未暴露 /api/ai/employees（404），与后端 200 不一致 | 否 | audit-data/AI-001 |

## R1-003 知识库 3 条文档标题、来源与切片均为 U+FFFD 乱码，检索“设备”0 命中

- 严重度：P1；中心：platform；功能：知识库：接入来源、检索、条目
- 期望：文档标题/sourceRef/切片应保留原始中文（如“设备维护说明”），检索“设备”应命中对应文档。
- 实际：GET /api/knowledge/documents 200 返回 3 条，title 与 sourceRef 全为 U+FFFD（如 0e4bac89-… “��Ӧ��׼…”）；POST /api/knowledge/search {"query":"设备"} → 200 {"items":[],"hiddenFields":[]}，3 篇文档 0 命中；POST /api/knowledge/similar 返回 3 个 chunk，title/text 同样乱码。
- 复现：1) 用 Bearer+Cookie+Origin 直连 GET http://127.0.0.1:3104/api/knowledge/documents?page=1&pageSize=20；2) POST /api/knowledge/search {"query":"设备"}；3) POST /api/knowledge/similar {"query":"设备"}。脚本 scripts/api-battery-direct.mjs。
- 疑似文件：-
- 建议 lint：-

## R1-004 工作台卡死在 Loading plugins…（插件与 ws 会话流 403），全部中心不可进入

- 严重度：P1；中心：platform；功能：工作台可用性（数据中心/应用中心/AI 中心入口）
- 期望：dev-login 后 /workbench 应加载插件并渲染五个中心导航；个人运行时 ready 时应可恢复。
- 实际：01:14–01:26 连续 4 次（含全新浏览器上下文 + 新 dev-login）加载 25s 仍只剩 “HARNESS Loading plugins…”，root innerHTML 273B；控制台反复 ws://127.0.0.1:9230/ingest 403、插件资源 403、[session-status] “该会话流未获准访问”；同时 GET /metaontoos-platform/personal-runtime → 200 {"status":"ready","accountId":"0c70afbb-…"}。01:10 同一 Playwright 方式曾成功渲染并截图 11/12/13。
- 复现：playwright: goto http://127.0.0.1:3103/metaontoos-platform/auth/dev-login → 等待跳 /workbench → 等待 25s → body 文本仍为 Loading plugins…；脚本 scripts/blank-diag.mjs、scripts/fresh-session.mjs。
- 疑似文件：-
- 建议 lint：-

## R1-008 DSH 0.2.3-alpha.2 升级的测试迁移未完成，dsh-workbench 全量测试 31/578 失败（EXIT=1）

- 严重度：P1；中心：platform；功能：0.2.1-alpha.5 -> 0.2.3-alpha.2 升级 / 质量门禁
- 期望：升级后 integrations/dsh-workbench 测试在 0.2.3 环境全绿，或明确 skip 并说明前提；CI source 门可通过。
- 实际：node --test integrations/dsh-workbench/test/*.test.mjs 得到 578 tests / 546 pass / 31 fail / 1 skipped / EXIT=1。至少 4 项为确定性迁移缺口：personal-runtime-image.test.mjs:61/62 与 :93 仍构造 {overlays}，而 0.2.3 dsh-app-boot readProfilePatches 读取 context.overlayPaths（lib/index.js:8800 抛 undefined.flatMap）；:75 使用 0.2.3 已不再导出的 official.PROFILE_TEMPLATES（抛 reading 'web'）；personal-runtime-build-mirror.test.mjs:22 仍断言旧镜像 digest。另有 4 项 reading 'fiber'、metaontoos-agent-preset.test.mjs:93 'Official preset services are not ready.'、recognition-runtime 0!==2、YAMLException unknown tag !<tag:yaml.org,2002:js>（测试用 plain js-yaml 解析 0.2.3 bundle 的 !ctx.get 标签）。部分失败还叠加本地 integrations/dsh-workbench/node_modules 仍为 0.2.1 的陈旧安装。
- 复现：cd D:\Hermes\Workspace\10_Projects\MetaPlatform-Ontology; node --test integrations/dsh-workbench/test/*.test.mjs; echo EXIT=$LASTEXITCODE
- 疑似文件：-
- 建议 lint：-

## R1-009 个人运行时镜像 digest 已改，build-mirror 测试仍断言旧 digest，定向测试必红

- 严重度：P1；中心：platform；功能：personal-runtime 镜像可复现性门禁
- 期望：personal-runtime/Dockerfile:1 更新为新 digest 时，personal-runtime-build-mirror.test.mjs 同步更新断言。
- 实际：Dockerfile:1 为 node:24-bookworm-slim@sha256:dc26ae92c9fb15cf6b1d63e20f0944b2efe0f115b20e00be48fb23fceb061c54；测试仍断言 sha256:a5f4366e834695d5f363b920c104953a535d3a9864d1bdf74566a0ebe01daee5，实测 AssertionError（expected /^FROM node:24-bookworm-slim@sha256:a5f4366e.../）。
- 复现：cd D:\Hermes\Workspace\10_Projects\MetaPlatform-Ontology; node --test integrations/dsh-workbench/test/personal-runtime-build-mirror.test.mjs; echo EXIT=$LASTEXITCODE
- 疑似文件：-
- 建议 lint：-

## R1-010 本机运行实例与已安装依赖仍停留在 0.2.1-alpha.5，0.2.3 agentTeams 能力未被真实验证

- 严重度：P1；中心：platform；功能：feature policy / native sync / 个人运行时版本一致性
- 期望：声明 0.2.3-alpha.2 的宿主在 npm ci 后以 0.2.3 依赖启动，并在该实例上验证 agentTeams 能力与 native sync。
- 实际：package.json/package-lock.json 目标为 0.2.3-alpha.2，但 integrations/dsh-workbench/node_modules/@deepseek-ai/dsh 实际为 0.2.1-alpha.5，缺少 dsh-agent-team/dsh-tool-agent-team/dsh-client-ui-agent-team；仅 .local/node_modules 是 0.2.3（测试用，2026-11-23 安装）。dev:status 显示 runningRevision=860e6ed3（HEAD fe794d58 的父提交，HEAD 仅文档），实例 startedAt 2026-11-25T15:17:29Z；容器内也未声明 0.2.3 依赖。因此运行中的 3103/3104 既不是 WIP 源码，也不是 0.2.3 依赖，不能据此宣称 0.2.3 的 agentTeams/feature policy 可用。
- 复现：npm run dev:status; node -e "console.log(require('./integrations/dsh-workbench/node_modules/@deepseek-ai/dsh/package.json').version)"; node -e "console.log(require('./integrations/dsh-workbench/.local/node_modules/@deepseek-ai/dsh/package.json').version)"
- 疑似文件：-
- 建议 lint：-

## R1-001 草稿工作台无返回对象目录路径：Escape 后进入全屏草稿箱，关闭后仍困在编辑器，浏览器后退退出工作台到登录页

- 严重度：P2；中心：platform；功能：A6 草稿工作台（新建本体→创建对象→Escape）
- 期望：对象创建过程中按 Escape 应回到对象目录或提供明确的「返回本体列表/关闭工作台」入口；关闭草稿箱后应回到可导航的对象目录，不丢失未保存草稿。
- 实际：按 Escape 打开全屏 `object-draft-inbox`（待完成 1，未命名本体对象，保存时间 01:03:27/01:16:58）并盖住编辑器；点击「关闭草稿箱」后仍停留在草稿箱/编辑器；面包屑「本体中心 / 对象目录」为纯 span 不可点击；侧栏仅切换对象目录/本体图谱/语义与口径/动作与编排/数据源绑定/版本与发布，无「返回本体列表」；浏览器后退落到 `/login` 营销页（「登录平台 / 正在准备登录...」），不是本体列表，未保存上下文丢失。
- 复现：登录 http://127.0.0.1:3103/workbench,点击侧栏 button[aria-label=本体中心] 进入「本体列表」（v23.1，34 对象）,点击「新建本体」进入本体工作台（版本 1·草稿·未保存）,点击「创建对象」→ 出现 [data-testid=object-creation],按 Escape → 出现全屏 [data-testid=object-draft-inbox]，background 编辑器不可达,点击「关闭草稿箱」→ 仍停留在草稿箱/编辑器，无返回本体列表控件,浏览器后退 → 退出工作台到 /login 营销页
- 疑似文件：-
- 建议 lint：-

## R1-005 内核 API 查询不存在的模型版本返回 200 + body null，与语义接口 404 不一致

- 严重度：P2；中心：platform；功能：本体发布→数据对象目录→数据服务交叉验证
- 期望：未发布/不存在的版本应返回 404（语义接口 GET /api/data/semantic/objects?version=999 已是 404）。
- 实际：GET http://127.0.0.1:3104/api/ontology/kernel/models/local-ontology/versions/999 → 200，Content-Type JSON，body 为 null；同版本经语义接口 objects → 404。
- 复现：直连 3104：GET /api/ontology/kernel/models/local-ontology/versions/999（Bearer+Cookie+Origin），脚本 scripts/api-battery-direct.mjs。
- 疑似文件：-
- 建议 lint：-

## R1-006 数据目录/语义目录读取 4.8–12.9s，UI 多次显示“无法读取/请重试”

- 严重度：P2；中心：platform；功能：数据目录与语义目录可用性/可观测性
- 期望：5 行资产列表与语义 status/catalog 应在秒级返回（契约与宿主 15s 超时内余量充足）。
- 实际：assets?pageSize=5 直连 4792ms；语义 status 首次直连 12879ms（service-calls 有记录 durationMs=12879，2026-11-25T17:11Z），二次 323ms；经 3103 干净会话：kernel/models 4051ms、semantic/catalog 2890ms、semantic/status 4479ms；kernel/models 另一次 6627ms。UI 出现“无法读取本体内核版本目录，请稍后重试”“当前个人工作台请求无法完成”。
- 复现：scripts/api-battery-direct.mjs；scripts/clean-routes.mjs；GET /api/data/service-calls 查看 semantic/status 耗时记录。
- 疑似文件：-
- 建议 lint：-

## R1-011 工作树夹带 26MB+ 未跟踪生成物与 508KB 备用 lock，存在误提交风险

- 严重度：P2；中心：platform；功能：提交边界 / 质量门禁
- 期望：生成物（.archify/.rsi/graphify-out、备用 package-lock.npmmirror.json、临时脚本）不入库或在 .gitignore 中显式排除。
- 实际：未跟踪：.archify/（58 文件 7.7MB）、graphify-out/（57 文件 18.7MB）、.rsi/（26 文件 54KB）、integrations/dsh-workbench/package-lock.npmmirror.json（508KB）、backend/scripts/rehearse-g5-models.ts、scripts/verify-phase5-local.ps1。与 0.2.3 升级混在同一工作树，git add -A 会一并提交。
- 复现：git status --porcelain; (Get-ChildItem .archify,graphify-out -Recurse -File | Measure-Object Length -Sum).Sum
- 疑似文件：-
- 建议 lint：-

## R1-012 3104 业务 API 直连响应缺少安全头，与 3103 宿主代理不一致

- 严重度：P2；中心：platform；功能：CORS/安全头/错误脱敏
- 期望：即使 3104 只应被宿主访问，401/404 等响应也应统一带 X-Content-Type-Options: nosniff、Cache-Control: no-store。
- 实际：3104 /api/__nope 404 {code:INVALID_REQUEST} 与 /api/data/integration/connectors 401 {code:UNAUTHORIZED} 响应缺少 X-Content-Type-Options 等安全头；同源 3103 各代理前缀的 401 均带 nosniff/no-store。鉴权本身正确（带浏览器 cookie 访问 3104 仍 401，未泄露内部信息）。
- 复现：curl.exe -s -D - -o NUL http://127.0.0.1:3104/api/__nope; curl.exe -s -D - -o NUL http://127.0.0.1:3104/api/data/integration/connectors
- 疑似文件：-
- 建议 lint：-

## R1-013 platform.log 无时间戳，启动期连续 13 次 lease/ensure 异常无法定序

- 严重度：P2；中心：platform；功能：个人运行时 lease/日志可观测性
- 期望：平台日志每行带 ISO 时间戳/级别；lease 冲突可定位到具体启动时刻与实例。
- 实际：D:/Hermes/Runtime/MetaOntoOS/development/platform.log 所有行均无时间戳；line 594-605 连续 13 行 'metaontoos-personal-runtime-ensure another live or uninspectable manager owns the runtime'，之后才出现 'Personal runtime config' 与 'Personal dsh gateway ready'；文件 LastWriteTime=2026-11-25 23:17:32（与进程启动一致），无法判断冲突是本次启动重试还是历史残留。
- 复现：Get-Content D:/Hermes/Runtime/MetaOntoOS/development/platform.log | Select-Object -Skip 593 -First 13
- 疑似文件：-
- 建议 lint：-

## R1-014 个人运行时容器无 HEALTHCHECK，且日志出现明文 HTTP 与 inspector/devtools 会话

- 严重度：P2；中心：platform；功能：镜像健康检查 / 运维边界
- 期望：容器有 HEALTHCHECK；生产镜像不启用 inspector；监听说明与实际暴露边界一致。
- 实际：docker inspect metaontoos-personal-412ae1eb045a-f77c564128f78337e53b：Healthcheck=null，RestartCount=0，仅发布 127.0.0.1:52046->3080，NODE_ENV=production；Dockerfile 无 HEALTHCHECK（:1-20）。docker logs 出现 'dsh web: listening on 172.27.0.2 over plain HTTP; restrict this port to a trusted proxy or network' 与 'dsh inspector: devtools://devtools/bundled/...ws=127.0.0.1:9231'。inspector 绑定容器内 127.0.0.1，未发布到宿主，风险受限但仍属生产镜像卫生问题。
- 复现：docker inspect metaontoos-personal-412ae1eb045a-f77c564128f78337e53b --format '{{json .State.Health}}'; docker logs --tail 25 metaontoos-personal-412ae1eb045a-f77c564128f78337e53b
- 疑似文件：-
- 建议 lint：-

## R1-015 个人容器内模型目录刷新持续失败，静默保留旧目录

- 严重度：P2；中心：platform；功能：模型可见性 / 凭据操作
- 期望：模型目录刷新失败应可观测并告警；凭据失败不应无限重试后静默降级。
- 实际：docker logs --tail 25 显示多次 '[llm-deepseek-api-key] model listing ... loaded 2 model(s)'，随后 'model listing refresh failed (Error: Personal credential operation failed.); keeping the previous catalog; check listing configuration and credentials'。用户看到的是旧目录，无 surface 错误。
- 复现：docker logs --tail 60 metaontoos-personal-412ae1eb045a-f77c564128f78337e53b
- 疑似文件：-
- 建议 lint：-

## R1-016 质量门禁 REL-03 警告：实现改动未同步 docs；Neo4j 文档端口与运行时漂移

- 严重度：P2；中心：platform；功能：REL-03 文档同步 / local-environment 准确性
- 期望：涉及实现变更的迭代同步更新 docs/；文档中的固定端口与运行时一致。
- 实际：node scripts/quality-gate.mjs：18 项 17 PASS 1 WARN 0 FAIL，WARN=REL-03（有实现改动但 docs/ 未更新）；CLAUDE.md 写 Neo4j 127.0.0.1:56643，实际容器的宿主端口为 57443；docs/development/local-environment.md 未记录 Neo4j 端口。
- 复现：node scripts/quality-gate.mjs; docker ps --filter name=neo4j --format '{{.Ports}}'
- 疑似文件：-
- 建议 lint：-

## R1-017 测试从包根 resolve 未声明的传递依赖 @deepseek-ai/dsh-agent-team，依赖 npm hoist 生效

- 严重度：P2；中心：platform；功能：feature policy 测试 / 依赖声明
- 期望：测试需要直接 import 的包必须在 package.json 显式声明，或从 .local 安装根解析。
- 实际：dsh-feature-policy.test.mjs:91 createRequire(new URL('../package.json', import.meta.url)) 后 :96 require.resolve('@deepseek-ai/dsh-agent-team')，但 integrations/dsh-workbench/package.json 只声明 @deepseek-ai/dsh，agent-team 是 0.2.3 的传递依赖；本地 stale 0.2.1 安装下直接失败，CI 下依赖 hoist 才可能成功，属脆弱假设。
- 复现：node --test integrations/dsh-workbench/test/dsh-feature-policy.test.mjs（本地 0.2.1 安装：Cannot find module '@deepseek-ai/dsh-agent-team'）
- 疑似文件：-
- 建议 lint：-

## R1-002 认证依赖短暂不可用时登录页只显示「正在准备登录...」，无错误提示与重试入口

- 严重度：P3；中心：platform；功能：A8 鉴权 / 登录入口可用性
- 期望：账号/会话接口不可用时，登录页应给出结构化错误与重试入口，或降级为可用的登录表单。
- 实际：2026-11-26 01:27 前后：`GET /metaontoos-platform/auth/dev-login` 返回 404 `{"message":"账号接口不存在。"}`；`/api/session/list`、`/metaontoos-platform/auth/session` 出现 503；`/login` 在 2.5s+ 内无任何 input，仅显示「登录平台 / 正在准备登录...」，无错误文案/重试按钮。01:33 同一接口恢复 303 到 /workbench，登录页随后可渲染。
- 复现：在 01:20–01:30 窗口访问 http://127.0.0.1:3103/login,观察页面无邮箱/密码输入，仅「正在准备登录...」,访问 /metaontoos-platform/auth/dev-login → 404 账号接口不存在,同时段 /api/data/semantic/catalog 等出现 503,01:33 重试 dev-login → 303 /workbench
- 疑似文件：-
- 建议 lint：-

## R1-007 宿主代理未暴露 /api/ai/employees（404），与后端 200 不一致

- 严重度：P3；中心：platform；功能：数字员工列表/团队与子代理入口
- 期望：AI 中心数字员工目录经 3103 宿主代理可读，或契约明确该端点仅供内部。
- 实际：GET http://127.0.0.1:3103/metaontoos-platform/ai-api/employees → 404 {"message":"本体接口不存在。"}；直连 GET http://127.0.0.1:3104/api/ai/employees → 200（2 名已发布员工）。ai-api-host 白名单无 /employees（ai-api-host.mjs:7）。
- 复现：Playwright dev-login 后同源 fetch /metaontoos-platform/ai-api/employees（无手加头）→ 404；直连 3104 同路径 → 200。
- 疑似文件：-
- 建议 lint：-

