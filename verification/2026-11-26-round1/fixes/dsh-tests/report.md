# Round1 · DSH 框架 P1 测试迁移修复报告

STATUS: DONE

- 仓库：`D:\Hermes\Workspace\10_Projects\MetaPlatform-Ontology`
- 分支：`audit/round1-2026-11-26`（HEAD `fe794d58`，未提交、未 push、未 checkout/merge）
- 修复范围：`aud-dsh-01`、`aud-dsh-02`、`aud-dsh-10`
- 改动范围：仅 `integrations/dsh-workbench/test/**`（8 个测试文件）；未改 `package.json` / `package-lock.json`，未改任何产品代码
- 验证环境：Node v26.3.0 / npm 11.16.0；0.2.3-alpha.2 依赖来自 `integrations/dsh-workbench/.local/node_modules/@deepseek-ai/*`，另用根 `node_modules` 的 0.2.3 树验证“显式声明依赖”路径

## 0 结果先行

| 命令 | 修复前 | 修复后 |
| --- | --- | --- |
| `node --test integrations/dsh-workbench/test/*.test.mjs` | 578 tests / 546 pass / **31 fail** / 1 skip / EXIT=1 | **580 tests / 579 pass / 0 fail / 1 skip / EXIT=0** |
| `npm run typecheck --prefix integrations/dsh-workbench` | 未通过（本轮不单独采集旧基线） | **EXIT=0**（`tsc --noEmit`，无输出） |

原始日志：

- 修复前全量：`verification/2026-11-26-round1/v3-dsh-platform/dsh-tests.log`（审计基线，578 tests / 546 pass / 31 fail / 1 skip）
- 修复前定向：`verification/2026-11-26-round1/fixes/dsh-tests-cluster-before.log`（39 tests / 13 pass / 26 fail）、`dsh-tests-priority.log`（11 tests / 9 pass / 1 fail / 1 skip）
- 修复后全量：`verification/2026-11-26-round1/fixes/dsh-tests-full-after.log`（`ℹ tests 580` / `ℹ pass 579` / `ℹ fail 0` / `ℹ skipped 1` / EXIT=0）
- 修复后 typecheck：`verification/2026-11-26-round1/fixes/dsh-tests-typecheck.log`（EXIT=0）
- feature-policy 单文件：`verification/2026-11-26-round1/fixes/dsh-tests-fp-now3.log`（19 pass / 0 fail）

唯一 skip 说明（非本轮新增、未掩盖 0.2.3 核心路径）：`personal-runtime-image.test.mjs` 的
`curated runtime code stays readable by the non-root image user under a private release umask`
带 `{ skip: process.platform === 'win32' }`。该用例验证 POSIX umask/权限语义，Windows 上无法执行；CI 为 Linux，会真实运行。本轮未改该用例。

## 1 aud-dsh-01：31 处测试迁移失败

修复前 31 fail 按测试文件归为 8 组：personal-runtime-image 3、personal-runtime-build-mirror 1、
recognition-runtime 1、account-webserver-client-discovery 3、account-webserver-patch 1、
authenticated-settings-client 2、metaontoos-agent-preset 1、dsh-feature-policy 19。

### 1.1 personal-runtime-image.test.mjs（3 fail）

根因：

1. 0.2.3 `dsh-app-boot.readProfilePatches` 读取 `context.overlayPaths`（文件路径数组，走
   `loadOverlayPatches`），0.2.3 已无 `context.overlays`；旧测试仍传已解析的行数组，`undefined.flatMap`。
   - 依据：`.local/node_modules/@deepseek-ai/dsh-app-boot/lib/index.js:8805`
     `...context.overlayPaths.flatMap((path) => loadOverlayPatches(binName, path))`
   - 依据：同文件 `:11653` `function loadOverlayPatches(...)`（读文件 + `parsePatchList(..., "overlay")`）
2. `PROFILE_TEMPLATES` 改由 `@deepseek-ai/dsh-official-bundles` 导出，测试却从 `dsh-app-boot` 取，
   `official.PROFILE_TEMPLATES` 为 `undefined`，随后 `reading 'web'`。
   - 依据：`.local/node_modules/@deepseek-ai/dsh-official-bundles/lib/index.js:4` 定义、`:201` 导出
3. 冷启动 registry fixture 未提供 `agents` 服务：0.2.3 `dsh-agent-preset-registry` 的
   `static inject = ["loader","sessionProjections","agents"]`，其 fiber 停在 pending，导致
   `Official preset services are not ready.`
   - 依据：`.local/node_modules/@deepseek-ai/dsh-agent-preset-registry/lib/index.js:439-443`

修复（`integrations/dsh-workbench/test/personal-runtime-image.test.mjs`）：

- `:28-29` 从 `@deepseek-ai/dsh-official-bundles` 取 `PROFILE_TEMPLATES` 放进 `official`
  （`web.bundles = [dsh-base, dsh-web-app]`）；`:78` 使用 `official.PROFILE_TEMPLATES.web.bundles`。
- `:61-64`、`:99-101` 将过滤掉 `insert` 行的 personal patch 用 `js-yaml` dump 到
  `personal.overlay.yml`，再传 `overlayPaths: [overlayPath]`；保留
  `.filter(row => !row.insert)`，因为 insert 行指向镜像内 `/opt/metaontoos/*`，fixture 中不存在。
- `:94-97` 增加 `agents-fixture.mjs`（`export function apply(ctx) { ctx.provide('agents', {}) }`），
  在 `agent-preset-registry` 之前挂载。

说明：`personal-runtime/entrypoint.mjs` 生成的 personal patch 已检查无 `!!js` 标签
（`Select-String '!!js|__jsExpr'` 无匹配），因此 `js-yaml` dump/load 往返不丢语义；风险见 §5。

### 1.2 personal-runtime-build-mirror.test.mjs（1 fail）—— 兼 aud-dsh-02

根因：测试把 digest 手写死，`personal-runtime/Dockerfile:1` 更新后未同步：
`FROM node:24-bookworm-slim@sha256:dc26ae92c9fb15cf6b1d63e20f0944b2efe0f115b20e00be48fb23fceb061c54 AS dependencies`，
测试仍断言旧值 `a5f4366e...`。

修复（`:22-26`）：不再手写 digest，而是从 Dockerfile 第 1 行读取并继续校验“sha256 钉扎”：

```js
const pinned = source.match(/^FROM node:24-bookworm-slim@sha256:([0-9a-f]{64}) AS dependencies$/m);
assert.ok(pinned, 'dependencies stage must pin node:24-bookworm-slim by sha256 digest');
assert.equal(pinned[1].length, 64);
assert.match(pinned[0], /^FROM node:24-bookworm-slim@sha256:[0-9a-f]{64} AS dependencies$/m);
```

原有 Debian 镜像源/apt 安全选项断言（`:23-25` 之后）保持不变。
此修复消除“同一 digest 两处手写”的漂移根因，没有放宽“必须 sha256 钉扎”的要求。

### 1.3 recognition-runtime.test.mjs（1 fail，`0 !== 2`）

根因：

1. 插件顺序逆依赖：0.2.3 `AgentRegistry` 与 `SystemPrompt` 都 `inject ["sessionProjections"]`，
   而 `SessionProjectionRegistry` 排在它们之后，两个 fiber 停在 state 0。
   - 依据：`.local/node_modules/@deepseek-ai/dsh-agent/lib/index.js:439`；
     `.local/node_modules/@deepseek-ai/dsh-system-prompt/lib/index.js`（`static inject` 含 sessionProjections）
2. `ctx.tools.execute` 在 0.2.3 是批式 API（`{calls, agent, signal}` → `{results:[{callId,result}]}`），
   且原生执行器不再默认挂载，需 `@deepseek-ai/dsh-tool-executor-native`。
   - 依据：`.local/node_modules/@deepseek-ai/dsh-tools/lib/index.js:642`（execute(input) 批式）；
     `.local/node_modules/@deepseek-ai/dsh-tool-executor-native/lib/index.js`（`apply` 中
     `ctx.tools.setExecutor(new NativeToolExecutor(ctx))`）

修复（`:9,:13,:17`）：加载并挂载 `toolExecutorPlugin`；顺序改为
`[SessionProjectionRegistry, AgentRegistry, SessionStore, LlmRuntime, SystemPrompt, ToolRuntime, toolExecutorPlugin, AgentLoop]`；
`execute` 改为批式调用并返回 `batch.results[0].result`。

### 1.4 account-webserver-client-discovery.test.mjs（3 fail，`reading 'fiber'`）

根因：0.2.3 `SyncedConfigPublisher` 读取 `entry.fiber.ctx.fiber`；旧 fixture 只给 `fiber: {}`。
- 依据：`.local/node_modules/@deepseek-ai/dsh-client-modules/lib/index.js:259`
  `this.track(entry.options.name, entry.fiber.ctx.fiber)`

修复（`:48`）：`fiber: { ctx: { fiber: { state: 0 } } }`（state 0 = 未实例化，track 提前返回，
不触碰 `ctx.on`，与“仅有 loader 源、无运行时 fiber”的测试语境一致）。
`dsh-feature-policy.test.mjs:477` 的同构 fixture 同步修复。

### 1.5 account-webserver-patch.test.mjs（1 fail，YAML `unknown tag !!js`）

根因：0.2.3 `@deepseek-ai/cordis-plugin-include` 不再导出 `entryListSchema`（导出的 schema 由
`parseEntryYaml` 内部持有），测试把 `undefined` 传给 `js-yaml` 的 `schema`，导致官方 bundle patch
中的 `!!js` 标签无法识别。
- 依据：`.local/node_modules/@deepseek-ai/cordis-plugin-include/lib/index.js:418`
  `function parseEntryYaml(...)`；`:399-405` 定义 `tag:yaml.org,2002:js`；`:987` 导出清单（无 `entryListSchema`）

修复（`:25,:29,:32,:49,:65`）：改用 `parseEntryYaml` 解析 bundle 层与两处 patch 字符串，删除 `js-yaml` 依赖。
`dsh-feature-policy.test.mjs` 的 bundle 层与 `dshRuntimePatch()` 解析同步替换。

### 1.6 authenticated-settings-client.test.mjs（2 fail，`undefined.flatMap`）

根因：同 §1.1，`profileContext` 仍传 `overlays: []`。
修复（`:68`）：`overlayPaths: []`。

### 1.7 metaontoos-agent-preset.test.mjs（1 fail，`Official preset services are not ready.`）

根因：0.2.3 preset registry 的 `static inject` 含 `"agents"`（依据同 §1.1 第 3 点）。该单测只挂
`sessionProjections`/`SystemPrompt`/registry，没有 AgentRegistry，registry fiber 永不 active，
`src/metaontoos-agent-preset.mjs:56` 抛出该错误。
修复（`:90`）：在任何插件前 `ctx.plugin({ apply(scope) { scope.provide('agents', {}); } })`。
该 fake 只满足 registry 的 inject 声明，registry 实现并不调用 `ctx.agents`（`dsh-agent-preset-registry` 全文无
`this.agents` 调用，只有 `:585` 列表、`:786` acquireScope 的命名参数），不改变被测行为。

### 1.8 dsh-feature-policy.test.mjs（19 fail）

五个独立根因：

(a) **fixture 插件顺序**（15 个用例失败于 `AgentRegistry 0 !== 2`）。同 §1.3，`SessionProjectionRegistry`
必须最先挂载；修复后 fixture 顺序（`:53-56`）：
`[SessionProjectionRegistry, AgentRegistry, SessionStore, LlmRuntime, SystemPrompt, ToolRuntime, toolExecutorPlugin, LocalFs, WorkingDirectoryService, SessionQuery, SubagentRuntime]`。

(b) **`spawn_teammate` 在 0.2.3 服务端已不存在**。`@deepseek-ai/dsh-tool-agent-team` 只注册
`team_task_create/get/list/update`（`:146/:182/:250` 等），`spawn_teammate` 仅残留在客户端代码
（`dsh-client-ui-tool/lib/client.js`、`dsh-cordis-client-runner/lib/client.js`）。修复：测试中所有
`spawn_teammate` 断言替换为 0.2.3 真实工具 `team_task_create` / `team_task_list`（`:134,:153,:255-259,:268-269,
:313-316,:394-409,:426,:442`）。

(c) **直控工具迁到 `@deepseek-ai/dsh-tool-subagent-control`**（`list_agents` / `wait_agent` /
`send_message` / `interrupt_agent`），且 `list_agents` 依赖 `sessionQuery` 服务；否则返回
`SUBAGENT_CONTROL_QUERY_UNAVAILABLE`：
`listing subagents requires the sessionQuery service (load @deepseek-ai/dsh-session-query)`
（`.local/node_modules/@deepseek-ai/dsh-subagent/lib/index.js:2472-2473`）。
修复：加载并挂载 `subagentControlPlugin`（`:24,:62`），runtime extras 增加 `SessionQuery`（`:28,:31,:120`），
fixture 顺序中 `SessionQuery` 排在 `SubagentRuntime` 之前（`static inject = ["sessions","sessionProjections"]`，
`dsh-session-query/lib/index.js:1079`）；`list_agents` 的结果按 0.2.3 形状断言
（`:263` `result.value.agents[0].name === 'lead'`，schema 为 `{running,limit,agents}`）；
`flags.subagents=true` 时允许直控工具出现在 schema 中（`:176-178`）。

(d) **`ToolsService.presentAs` 已移除**（`dsh-tools/lib/index.js:407`
`mode: z.never().description("Removed. Mount a native or PTC tool executor instead.")`，`:408` 说明
`maxParallelSubCalls` 也迁走）。修复 PTC 用例（`:293-309`）改为 0.2.3 真实路径：
提供 `ptcRuntime = { language: 'typescript', programFormat: 'function-body' }`，在 preset scope 挂载
`ptcExecutorPlugin`，用 `await ctx.systemPrompt.assemble({scope})` 取模型可见 schema（`:302-303`
断言仅 `['run_code']`），并断言直接调用受限工具返回
`/only `run_code` is callable directly/`（`:308`）。
依据：`dsh-tool-executor-ptc/lib/index.js:325`（拒绝消息）、`:328-332`（describe 仅 run_code）。

(e) **YAML schema**：同 §1.5，`parseEntryYaml` 替换 `entryListSchema`。

另外 `dsh-feature-policy.test.mjs` 顶部的 dual-install 用例改为锚定“显式声明的 `@deepseek-ai/dsh` 安装”
（`:14-15`），见 §2。

## 2 aud-dsh-10：测试 resolve 未声明的传递依赖

根因：旧测试 `createRequire(new URL('../package.json'))` 从包根 resolve 15 个 runtime 模块（含
`@deepseek-ai/dsh-agent-team`），但 workbench 只显式声明 `@deepseek-ai/dsh`；成功依赖 npm hoist，
stale/不同 hoisting 布局下即 `Cannot find module`。

修复（test 侧，`dsh-feature-policy.test.mjs:14-15`）：

```js
const installedRequire = createRequire(
  createRequire(new URL('../package.json', import.meta.url)).resolve('@deepseek-ai/dsh/package.json')
);
dualInstallation = require.resolve('@deepseek-ai/dsh-scope') !== installedRequire.resolve('@deepseek-ai/dsh-scope');
```

即：只要求 workbench 显式声明的 `@deepseek-ai/dsh` 可解析；其余 runtime 模块经该安装的依赖树解析，
不再假设每个 runtime 插件都是 workbench 的直接依赖。dependency 缺失会以“dsh 自身依赖树不完整”明确报错，
而不是随机 hoist。
说明：既有 WIP 的 `package.json`/`package-lock.json` 已把 `@deepseek-ai/dsh-agent-team: 0.2.3-alpha.2`
加入 devDependencies（非本轮改动）；本轮未再改 package 文件，因此无需 `npm ci` 同步 lock。

## 3 改动文件清单（均为 test）

1. `integrations/dsh-workbench/test/personal-runtime-image.test.mjs`：PROFILE_TEMPLATES 来源、`overlayPaths`、agents fixture。
2. `integrations/dsh-workbench/test/personal-runtime-build-mirror.test.mjs`：digest 从 Dockerfile:1 读取，保留 sha256 钉扎断言。
3. `integrations/dsh-workbench/test/recognition-runtime.test.mjs`：插件顺序、native executor、批式 execute。
4. `integrations/dsh-workbench/test/account-webserver-client-discovery.test.mjs`：fixture fiber 形状。
5. `integrations/dsh-workbench/test/account-webserver-patch.test.mjs`：`parseEntryYaml` 替换 `entryListSchema`/`js-yaml`。
6. `integrations/dsh-workbench/test/authenticated-settings-client.test.mjs`：`overlayPaths: []`。
7. `integrations/dsh-workbench/test/metaontoos-agent-preset.test.mjs`：提供 `agents` fake。
8. `integrations/dsh-workbench/test/dsh-feature-policy.test.mjs`：§1.8 全部 + dual-install 锚定（aud-dsh-10）。

工作树中另有 5 个 test 文件的 diff（`ai-api-host`、`dsh-native-sync`、`dsh-runtime-host`、
`personal-runtime-gateway`、`personal-runtime-policy`）以及 backend/frontend/docs/scripts/integrations
源码改动，均属既有 WIP，本轮未触碰。

## 4 复现命令

```powershell
cd D:\Hermes\Workspace\10_Projects\MetaPlatform-Ontology
node --test integrations/dsh-workbench/test/*.test.mjs; echo EXIT=$LASTEXITCODE
npm run typecheck --prefix integrations/dsh-workbench; echo EXIT=$LASTEXITCODE
# 定向
cd integrations\dsh-workbench
node --test --test-reporter=spec test/dsh-feature-policy.test.mjs
node --test test/personal-runtime-image.test.mjs test/recognition-runtime.test.mjs test/personal-runtime-build-mirror.test.mjs
```

## 5 未解决项 / 风险

1. **本地根 `node_modules` 不是一次完整 `npm ci` 的产物**：本轮开始时执行过 `npm ci --ignore-scripts`
   但被网络/中断卡住，最终状态为“包目录基本齐全、缺 `.bin` 与 `.package-lock.json`”。全量测试的多数文件
   显式从 `.local` 加载 0.2.3，dual-install 用例从根树解析 0.2.3，均通过；但未在“全新 `npm ci` + `npm run setup`”
   的 CI 等价树上复跑。CI 会自行 `npm ci`，建议 lead 在 CI 或干净目录复核一次（尤其 hoisting 布局）。
2. **overlay 往返使用 `js-yaml`**：当前 `personalPatch()` 无 `!!js` 标签（已 grep 验证），故 dump/load 安全；
   若未来 patch 引入 `!!js` 表达式，`js-yaml` 会丢失标签语义。更稳的写法是用
   `cordis-plugin-include` 的 `parseEntryYaml`/`stringifyEntryYaml`（本轮为最小改动未切换）。
3. **产品代码死引用（未改，交回 lead）**：`integrations/dsh-workbench/host/feature-policy/index.mjs:32`
   `TEAM_TOOLS` 仍列 `spawn_teammate`，但 0.2.3 服务端已无该工具；属无效 deny 名，建议 P2 清理。
   同时 `employee-team-adapter.test.mjs` 仍以字符串断言 `spawn_teammate`（guard 语义映射
   `metaontoos_spawn_employee`），未失败，未改。
4. `recognition-inference.test.mjs` / `recognition-engine-stage.test.mjs` 的 fake `tools` 对象仍提供
   `presentAs`（测试替身接口，并非调用 0.2.3 ToolsService），未失败，未改。
5. 唯一 skip 为 Windows 上无法执行的 POSIX umask 用例（§0），CI Linux 会运行。

## 6 建议 lint 规则（可执行）

1. **禁止测试里硬编码上游 digest**：对 `integrations/dsh-workbench/test/**` 增加规则，禁止出现
   `sha256:[0-9a-f]{40,}` 字面量；镜像钉扎必须用正则从 Dockerfile 捕获后断言（正则示例见 §1.2）。
   实现：eslint `no-restricted-syntax` 匹配 Literal 中含 `@sha256:` 的字符串，或 CI grep 脚本
   `rg -n "sha256:[0-9a-f]{40,}" integrations/dsh-workbench/test` 必须无输出。
2. **禁止已移除的 0.2.3 API 名称**：`rg -n "entryListSchema|presentAs\\(|maxParallelSubCalls|spawn_teammate"
   integrations/dsh-workbench/test` 命中即失败（白名单允许 fake 接口与 guard 字符串，命中需注释豁免）。
3. **fixture 必须按 inject 拓扑挂载**：新增测试若同时挂 `AgentRegistry`/`SystemPrompt`，必须让
   `SessionProjectionRegistry` 先 `ctx.plugin` 且 `assert.equal(fiber.state, 2)`；可写共享 helper
   `mountRuntime(ctx)` 固化顺序，并用 `rg` 禁止手写顺序数组散落。
4. **`overlays` 字段禁入 0.2.3 测试**：`rg -n "overlays\\s*:" integrations/dsh-workbench/test` 应仅剩
   `overlayPaths`；配合 `dsh-app-boot` 版本断言（>=0.2.3）避免旧写法回流。
5. **require.resolve 必须显式声明**：CI 脚本解析测试中 `require.resolve('@deepseek-ai/...')` 的名称，
   断言其出现在 `integrations/dsh-workbench/package.json` 的 dependencies/devDependencies（或为
   `@deepseek-ai/dsh` 的依赖树成员，用 `npm ls` 校验）。禁止依赖 hoist 的隐式解析。
6. **0.2.3 API 导出契约测试**：新增 `test/api-contract.test.mjs`，从 `.local` import 测试依赖的模块，
   断言 `parseEntryYaml`、`PROFILE_TEMPLATES`、`dsh-tool-subagent-control`、`dsh-session-query` 等
   关键导出存在；升级 DSH 时先跑契约测试再跑全量，定位失败更快。
7. **CI 全量门槛**：保持 `node --test integrations/dsh-workbench/test/*.test.mjs` 在 `npm ci` 后运行，
   并新增 `--test-reporter=tap | grep "ℹ fail 0"` 的硬校验（当前 CI 已按退出码判定，可加 fail 计数冗余校验）。
