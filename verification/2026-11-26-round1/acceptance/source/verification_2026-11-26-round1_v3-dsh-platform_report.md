# MetaOntoOS 交叉审核 C — DSH 框架 × 平台稳定性 × 质量门禁

**STATUS: DONE**

- 仓库：`D:\Hermes\Workspace\10_Projects\MetaPlatform-Ontology`
- 分支：`audit/round1-2026-11-26`；HEAD `fe794d58`（仅文档提交）
- 运行实例：3103（/workbench）、3104（/health 200）；`runningRevision=860e6ed3`（= HEAD 的父提交）；实例 startedAt `2026-11-25T15:17:29Z`
- 审核方式：只读命令、HTTP 实测、docker 只读检查、测试/门禁实跑；未修改产品文件、未重启实例、未 npm install、未启动子代理
- 证据目录：`D:\Hermes\Workspace\10_Projects\MetaPlatform-Ontology\verification\2026-11-26-round1\v3-dsh-platform`
- 缺陷统计：**P0=0，P1=3，P2=7（共 10）**；findings 见 `findings.json`

## 一句话结论

DSH 0.2.3-alpha.2 升级主线自洽、旧 CSS 变量与旧 agent-team bundle 引用已清理，但**未提交 WIP 的测试迁移未完成（31/578 失败、至少 4 项 CI 必红），且运行实例仍是 0.2.1 依赖**，因此 WIP 判定为「需修复，不可提交」；鉴权矩阵实测无未认证访问缺口，门禁除 dsh-workbench 测试外全绿。

## A. 工作树 WIP 审计

详见 `wip-assessment.md`。要点：

- **自洽部分**：package.json/lock 均为 0.2.3-alpha.2；`agentTeamBundle` 从 native sync 退场、`nativeFeatureBindings` 置空；host/feature-policy、runtime-patch、entrypoint、runtime-host 的包名从 `dsh-experimental-*` 统一为 `dsh-agent-team`/`dsh-tool-agent-team`/`dsh-client-ui-agent-team`；`configurableBundles` 移除 experimental profile；acceptance/probe 脚本同步。全仓运行代码已无旧 `--text-secondary/--text-primary/--border-color/--background-*`，改用 `--moo-color-*`。
- **阻断项**：
  1. `integrations/dsh-workbench/test/personal-runtime-image.test.mjs` 未迁移到 0.2.3 API：`:61-62`/`:93` 传 `overlays`，0.2.3 `readProfilePatches` 读 `context.overlayPaths`（`dsh-app-boot/lib/index.js:8800`）；`:75` 使用已移除的 `official.PROFILE_TEMPLATES`。
  2. `test/personal-runtime-build-mirror.test.mjs:22` 仍断言旧 digest `a5f4366e…`，Dockerfile:1 已改为 `dc26ae92…`。
  3. 本地 `integrations/dsh-workbench/node_modules` 仍为 0.2.1-alpha.5，仅 `.local` 为 0.2.3；package.json 已声明 0.2.3，存在声明/安装/运行三方漂移。
- **不应入库**：`.archify/` 7.7MB、`graphify-out/` 18.7MB、`.rsi/`、`package-lock.npmmirror.json`（508KB）、`rehearse-g5-models.ts`、`verify-phase5-local.ps1`。
- **建议拆分**：① 依赖升级 + 代码/测试迁移（须补 image/feature-policy 测试）② Docker digest + build-mirror 测试 ③ CSS token 迁移 ④ docs 更新（清 REL-03 WARN、修 Neo4j 端口）。逐文件结论见 `wip-assessment.md`。

## B. DSH 框架与宿主

### B1 宿主代理（data/knowledge/semantic/ontology/ai/shared/application/personal-ai）

- `account-webserver.mjs:14` `delegatedRoutes` 覆盖 9 个前缀；`ontology-api-host.mjs:39` `createOntologyApiHandler` 执行 authorize → `finish(rejection)`，同源校验、METHOD 白名单、15s 超时、`X-Content-Type-Options: nosniff`；`data-api-host.mjs:12-60` 路由表按前缀白名单转发。实测见 C 节，鉴权先于路由（未知路径也 401）。
- NET-05：本轮 WIP 未新增后端路由（仅升级/重命名/acceptance 调整），无需新增白名单；`quality-gate` NET-05 PASS。
- 风险：`dsh-feature-policy.test.mjs:96` 从包根 `require.resolve('@deepseek-ai/dsh-agent-team')`，而该包未在 package.json 声明（0.2.3 传递依赖，靠 hoist），本地 0.2.1 安装下直接失败（aud-dsh-10）。

### B2 个人运行时

- 镜像：`personal-runtime/Dockerfile` 基础镜像 digest 已更新，`USER 1000:1000`、`EXPOSE 3080`，**无 HEALTHCHECK**。
- 容器：`metaontoos-personal-412ae1eb045a-f77c564128f78337e53b`，Up ~2h，`127.0.0.1:52046->3080`，`RestartCount=0`，`docker inspect Healthcheck=null`。
- 日志：容器内 `dsh web: listening on 172.27.0.2 over plain HTTP; restrict this port to a trusted proxy or network`；出现 `dsh inspector: devtools://…ws=127.0.0.1:9231`（仅容器内回环，未发布宿主）；多次 `model listing refresh failed (Error: Personal credential operation failed.); keeping the previous catalog`。
- 平台日志：`platform.log` 全部行无时间戳，line 594-605 连续 13 行 `metaontoos-personal-runtime-ensure another live or uninspectable manager owns the runtime`，随后才输出 `Personal runtime config` / `Personal dsh gateway ready`；文件 LastWriteTime `2026-11-25 23:17:32`（与启动时刻一致）。`api.log` 无 ERROR/Exception，仅重复 `Local platform API ready…`。

### B3 feature policy / native sync（0.2.3 agentTeams）

- `.local/node_modules` 确为 0.2.3-alpha.2，含 `dsh-agent-team`、`dsh-tool-agent-team`、`dsh-client-ui-agent-team`；WIP 代码按官方内置能力移除 bundle 开关。
- **但运行中的 3103/3104 不是 0.2.3**：实例 revision 860e6ed3（不含未提交 WIP），`integrations/dsh-workbench/node_modules/@deepseek-ai/dsh` 仍为 0.2.1-alpha.5。故「0.2.3 下 agentTeams 真实可用」**未在运行实例上验证**，仅有代码与 `.local` 测试层证据；不宣称可用。

### B4 会话/团队/插件准入

- `GET /workbench`（带 dev-login 会话）HTTP 200、HTML 50561 bytes，`<title>HuntianOS…`，preload 清单含 `@metaontoos/platform-frontend/client.js`，说明官方客户端 HTML 已在官方 dsh 宿主下注入工作台插件；会话隔离依赖 `x-metaontoos-account-match`（缺失/不符 409 ACCOUNT_CHANGED）。
- 浏览器级实测未执行：任务指定的 `METAONTOOS_PLAYWRIGHT_PACKAGE=C:/Users/houuu/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/package.json` 在本机不存在（`Test-Path=False`），且未找到 `reverify-round3.mjs`。列为环境缺失，不作「已加载成功」结论。

## C. 鉴权矩阵（交叉验证）

| 入口/场景 | 期望 | 实测 |
| --- | --- | --- |
| 3103 九个代理前缀，无会话 | 拒绝且不泄密 | 全部 401 `{"code":"UNAUTHORIZED","message":"请登录后访问个人工作台。"}`，带 `nosniff`/`no-store` |
| 3103 未知路径，无会话 | 不泄露路由存在性 | 401（鉴权先于路由，未返回 404） |
| 3103 代理，伪造 cookie | 拒绝 | 401 `PERSONAL_ACCOUNT_UNAUTHORIZED` |
| 3103 代理，注入 X-Operator-Id/X-Account-Id/X-Role | 拒绝 | 400 `CALLER_IDENTITY_FORBIDDEN` |
| 3103 代理，evil Origin（含 OPTIONS） | 拒绝 | 403 `UNTRUSTED_ORIGIN`；无 `Access-Control-Allow-Origin` |
| 3103 代理，有效会话但缺 account-match | 拒绝 | 409 `ACCOUNT_CHANGED`（`personal-runtime-gateway.mjs:79-89`） |
| 3103 代理，有效会话 + account-match | 允许 | data/knowledge/semantic-data/ai/ontology/shared/ontology-kernel 7 前缀均 200 |
| 3104 业务 API，无令牌 | 拒绝且不泄密 | 401 `{"code":"UNAUTHORIZED"}`；`/health` 200 `ready:true`；未知路由 404 `INVALID_REQUEST` |
| 3104，浏览器 cookie / X-Forwarded-User 注入 | 拒绝（宿主令牌唯一边界） | 仍 401 |
| 3104 响应安全头 | 与 3103 一致 | **缺失** `X-Content-Type-Options`/`no-store`（aud-dsh-05） |
| 有效会话身份 | 结构化 | `/auth/session` 200：admin@metaontoos.com、principalId=local-operator、capabilities.dshAdmin=true |

- `dev-login` 仅回环可用（`account-auth-host.mjs:82-103`，非 127.0.0.1/::1 或未开 auth.devLogin 时 404 伪装不存在）；本机私有配置已开启，属本地开发预期。
- **未覆盖**：fixture 只有 admin 单账号（`local-account.json`），无法构造「已登录但无权限角色」会话，故 403 结构化错误未实测（不伪造通过）。已实测的 403 仅为 UNTRUSTED_ORIGIN。

## D. 质量门禁与 CI

| 命令 | 退出码 | 结果 |
| --- | --- | --- |
| `npm run typecheck --prefix backend` | 0 | 0 error |
| `npm test --prefix backend` | 1 | 546 tests / 519 pass / 17 fail / 10 skipped；17 项均因缺 dedicated acceptance DB 或未设 `METAONTOOS_ACCEPTANCE_MUTATIONS=true`，属环境未开，CI 已设 true |
| `node --test frontend/packages/workbench/tests/*.test.mjs` | 0 | 724 pass / 0 fail |
| `npm run typecheck --prefix integrations/dsh-workbench` | 0 | 无错误 |
| `npm run build --prefix frontend` | 0 | Vite 构建成功（index 0.92kB / css 38.62kB / js 189.77kB） |
| `node scripts/quality-gate.mjs` | 0 | 18 项：17 PASS / 1 WARN（REL-03 实现改动未同步 docs）/ 0 FAIL；`scripts/quality-gate.mjs:666` 仅 FAIL 时 exit 1（此前 exit 1 记录作废） |
| `node --test scripts/tests/quality-gate.test.mjs` | 0 | 18 pass / 0 fail |
| `node --test integrations/dsh-workbench/test/*.test.mjs` | 1 | **578 tests / 546 pass / 31 fail / 1 skipped**（见 aud-dsh-01/02） |

- CI（`.github/workflows/ci.yml`）五门结构存在：workflow-validation / source / prototype-browser / platform-browser / quality-gate，聚合 job `ci` 以 needs 串联。source 门先 `npm ci`（frontend/integrations/backend），再 `npm run setup --prefix integrations/dsh-workbench`（生成 `.local` 0.2.3 并 build），之后才跑 dsh 全量测试与 `METAONTOOS_DSH_REQUIRE_DUAL_RUNTIME=true` 三文件；因此 image 测试在 CI **不会 skip**，当前 31 红会阻断 source 门与合并/发布。
- **门禁红项**：`node --test integrations/dsh-workbench/test/*.test.mjs`（exit 1）。警告项：quality-gate REL-03。

## 缺陷 Top 5（详情见 findings.json）

1. **aud-dsh-01（P1）** 0.2.3 升级测试迁移未完成，31/578 失败；image 测试仍用 `overlays`/`PROFILE_TEMPLATES`，CI source 必红。
2. **aud-dsh-02（P1）** Docker digest 已更新但 `personal-runtime-build-mirror.test.mjs:22` 仍断言旧 digest，确定性失败。
3. **aud-dsh-03（P1）** 运行实例与依赖仍是 0.2.1，0.2.3 agentTeams 能力未被真实验证；不能据此宣称升级可用。
4. **aud-dsh-04（P2）** 26MB+ 未跟踪生成物 + 508KB 备用 lock 混在工作树，存在误提交风险。
5. **aud-dsh-05（P2）** 3104 直连 API 的 401/404 缺安全头，与 3103 代理不一致。

其余 P2：platform.log 无时间戳 + 启动期 13 次 lease 异常；个人容器无 HEALTHCHECK/plain HTTP/inspector 日志；模型目录刷新持续失败静默降级；REL-03 文档漂移 + Neo4j 端口文档不一致（56643 vs 57443）；测试依赖未声明的传递包（aud-dsh-06..10）。

## 边界与未覆盖

- 未做浏览器级插件加载验证（Playwright 包路径不存在）；仅有 HTTP/HTML 证据。
- 未构造只读/无权限账号，403 授权矩阵未覆盖。
- 未执行 npm install、未重启实例，故 0.2.3 真实运行行为、agentTeams UI/原生同步未验证；所有 0.2.3 行为结论仅限静态代码与 `.local` 测试层。
- backend 18 个验收用例需 `METAONTOOS_ACCEPTANCE_MUTATIONS=true` + disposable DB，本环境未开，不伪造通过。
- 未重复已关闭 issue #17。

## 证据文件

`report.md`（本文件）、`findings.json`、`gate-results.json`、`wip-assessment.md`、`backend-test.log`、`dsh-tests.log`、`auth-matrix.txt`/`auth-matrix.json`、`auth-bodies.txt`、`workbench.html`、`workbench.headers.txt`、`env-status.txt`、`wip-status.txt`、`cookies.txt`。
