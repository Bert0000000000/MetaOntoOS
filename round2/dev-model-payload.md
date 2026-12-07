# Issue #97 · 整模型 saveModel 294 KB 被 256 KiB 拦成 413：根因、阈值与验证证据

工作分支/工作树：当前并发工作树（未 commit / stage / push，未重启固定实例）。
修复文件：`backend/src/ontology-kernel/controller.ts`、`backend/src/app.ts`（仅 kernel `/commands` 路由 limit 与同类命令的上限判定）、`integrations/dsh-workbench/src/semantic-api-host.mjs`（仅该路由 limit）、新增 `backend/tests/ontology-kernel-platform-model-save.test.ts`、改写 `integrations/dsh-workbench/test/semantic-api-host.test.mjs` 的 envelope 用例。
未触碰（含明确禁止项）：`backend/src/ontology-kernel/service.ts`、`backend/src/ontology-kernel/object-release.ts`、`backend/src/ontology/repository.ts`、`backend/src/data|application|identity/**`、`frontend/**`。

## 1 根因

同一个 256 KiB 上限复制在四处，从浏览器一路到内核：

1. 前端（**本次未修**）：`frontend/packages/workbench/src/services/model-contract-validation.ts:133`
   `if(new TextEncoder().encode(JSON.stringify(frozen)).byteLength>256*1024)throw Error('模型命令超过 256 KiB，请减少定义后重试。')`，其注释（:128）自称对齐后端 256 KiB；由 `frontend/packages/workbench/src/services/http-ontology-kernel-service.ts:45` 对每条缓存命令调用。
2. 宿主：`integrations/dsh-workbench/src/semantic-api-host.mjs:240`（修复前）`if(Number(req.headers['content-length'])>maxCommandBytes)return finish(413,'请求超过 256 KiB。')`，以及 `:241` `readRequestBody(req,maxCommandBytes,…)`；`maxCommandBytes=256*1024`（:7）。
3. 后端 Fastify 路由：`backend/src/app.ts:390`（修复前）`if(route.url.startsWith('/api/ontology/kernel/'))route.bodyLimit=256*1024`（`/api/data/semantic/` 为 64 KiB，全局默认 2 MiB）。
4. 后端命令信封：`backend/src/ontology-kernel/controller.ts:41`（修复前）`Buffer.byteLength(JSON.stringify(value),'utf8')>256*1024` 与结构校验共用 `invalid()`（422 `INVALID_REQUEST`）。

真实数据：`verification/prod-crosscheck-20261127/round2/fixture-published.md` §4 —— head 291,464 B + release 快照，整条 `saveModel` 294,360 B > 262,144 B。宿主先拦成 413「请求超过 256 KiB。」，直连 3104 会被 Fastify 同限 413，即使绕过前两处也会在信封处 422。41 对象/40 绑定属正常规模，`saveModel` 又是受宿主令牌 + 账号/工作区/权限保护的管理写，因此不该共用普通命令的 256 KiB 预算。

## 2 修复：按 kind 选择上限，只给 `saveModel` 4 MiB

| 位置 | 改动 |
| --- | --- |
| `backend/src/ontology-kernel/controller.ts:14-18` | 新增 `COMMAND_BODY_LIMIT=256*1024`、`MODEL_SAVE_BODY_LIMIT=4*1024*1024`、`commandBodyLimit(kind)`（`saveModel` → 4 MiB，其余 256 KiB）、`commandBodyBytes(input)`、`oversized()`（413 `REQUEST_TOO_LARGE`） |
| `backend/src/ontology-kernel/controller.ts:50-52` | `semanticCommand` 先量体积再走结构校验：`if(commandBodyBytes(value)>commandBodyLimit(value.kind))oversized()`；超限从 422 变成 413，结构错误仍是 422 |
| `backend/src/app.ts:7` | import 上述常量/助手 |
| `backend/src/app.ts:393` | `onRoute`：`/api/ontology/kernel/commands` → `MODEL_SAVE_BODY_LIMIT`，其余 `/api/ontology/kernel/` 仍是 `COMMAND_BODY_LIMIT`，`/api/data/semantic/` 仍 64 KiB |
| `backend/src/app.ts:423` | Guard 在 Bearer 校验之后、身份绑定之前，对 `/commands` 按 `kind` 判上限；非 `saveModel` 且 >256 KiB 直接 413。Guard 属于 Nest 层，`DomainError` 能被 `ApiErrors` 过滤器转成契约 JSON | 
| `integrations/dsh-workbench/src/semantic-api-host.mjs:9-11` | `maxCommandBytes=256*1024` 保留；新增 `modelSaveBytes=4*1024*1024`、两条 413 文案、`commandLimit(value)` |
| `integrations/dsh-workbench/src/semantic-api-host.mjs:245-252` | `/commands` 读 body 上限 4 MiB（`model-check`/`mapping-*` 仍 256 KiB）；Content-Length > 上限先 413；解析 JSON 后按 `commandLimit(value)` 再判一次，**转发上游之前**拒绝 |

设计取向与理由：

- **不能只放宽路由**：`/api/ontology/kernel/commands` 承载 7 种 kind（`saveModel`/`publishModel`/`activateModel`/`adoptRecognitionCandidates`/`putObject`/`putRelation`/`publishObjectRelease`）。路由级 `bodyLimit` 只能按 URL 分，整体放宽到 4 MiB 会让普通写也拿到 16× 内存预算（DoS 面）。因此路由级只放宽该路径，真正的上限由解析后的 `kind` 决定，两头（后端 Guard + `semanticCommand`、宿主两份判定）一致。
- **宿主为何先解析再判**：Content-Length 只能看到总字节，无法知道 kind；若在头部就按 256 KiB 拒绝，294 KB `saveModel` 依旧进不来。所以 `/commands` 先按 4 MiB 读入、解析、按 `kind` 选上限，再决定是否转发；非 `saveModel` 的超限请求不会产生任何上游调用。
- **阈值 4 MiB 而非 2 MiB**：当前实测 294,360 B（16× 余量）；带 sections/release 快照的整模型会随对象数线性增长，2 MiB 对数百对象的模型余量偏紧，而 4 MiB 仍是有限管理写边界，且宿主响应侧另有 2 MiB 上限。

## 3 阈值表

| 端点 / 命令 | 修复前 | 修复后 |
| --- | --- | --- |
| `POST /api/ontology/kernel/commands`，`kind=saveModel` | 256 KiB（宿主 + Fastify + 信封三处） | **4 MiB**（宿主读入/转发、Fastify 路由、Guard、信箱判定一致） |
| 同路由其余 kind | 256 KiB | **256 KiB**（解析后按 kind 判；Guard 在身份门之前先拒） |
| 其他 `/api/ontology/kernel/*` | 256 KiB | 256 KiB |
| `/api/data/semantic/*` | 64 KiB | 64 KiB |
| 全局默认（未被上面覆盖的路由） | 2 MiB | 2 MiB |

## 4 测试证据（本机 Node v26.3.0，Windows）

新增 `backend/tests/ontology-kernel-platform-model-save.test.ts`，命名落在 `npm run test:ontology-kernel-platform` 的 `tests/ontology-kernel-platform*.test.ts` glob 内，无需改 `package.json`。三项用例：

1. `a 294,360 B saveModel fits the management envelope while every other kernel command keeps 256 KiB`
   ASCII 填充保证 `Buffer.byteLength(JSON.stringify(x))` 精确可控：断言 294,360 B 的 `saveModel` 通过 `semanticCommand`、恰好 4 MiB 通过；`4 MiB+1`、300 KiB `putObject`、`256 KiB+1` `putObject` 均抛 `{status:413,code:'REQUEST_TOO_LARGE'}`（不是 422）；200 KiB 与恰好 256 KiB `putObject` 仍通过。
2. `an oversized envelope is refused before the kernel service is called`
   fake kernel service 计数：两条超限命令 `service.command` 调用 0 次（不派发、不部分写入）；随后 294,360 B 的 `saveModel` 调用 1 次。
3. `the commands route carries a 294 KB saveModel but still refuses >4 MiB and non-saveModel over 256 KiB`（`server.inject`，不连库）
   - 294,360 B `saveModel` → **不是 413**（fake 配置停在身份门，503 `IDENTITY_UNAVAILABLE`）；
   - 4 MiB+1 `saveModel` → 413，`content-type: application/json`；
   - 300 KiB `putObject` → 413 且 `{message:'语义命令超出允许大小。',code:'REQUEST_TOO_LARGE'}`。

```
$ cd backend; npx tsx --test tests/ontology-kernel-platform-model-save.test.ts
✔ a 294,360 B saveModel fits the management envelope while every other kernel command keeps 256 KiB
✔ an oversized envelope is refused before the kernel service is called
✔ the commands route carries a 294 KB saveModel but still refuses >4 MiB and non-saveModel over 256 KiB
ℹ tests 3 / pass 3 / fail 0
```

宿主 `integrations/dsh-workbench/test/semantic-api-host.test.mjs` 的 envelope 用例改写为按 kind 断言（原用例把「300 KiB saveModel → 413」写成了契约，正是本 issue 的现象）：

```
$ cd integrations/dsh-workbench; node --test test/semantic-api-host.test.mjs
✔ kernel command envelope keeps 256 KiB for every kind except a whole-model saveModel
ℹ tests 28 / pass 28 / fail 0
```

新用例断言：200 KiB 与 294 KiB `saveModel` 均 200，且 `f.seen[1].body.length>256*1024`（真实整模型确实到了假上游）；4 MiB+1 `saveModel` 413 且 `f.seen` 不增长（未转发）；300 KiB `putObject` 413 且 `message==='请求超过 256 KiB。'`、未转发。宿主对上游的 413 仍按原样透传（`if(!response.ok)knownHttpStatus=response.status`，不变成 502）。

回归：

| 命令 | 结果 |
| --- | --- |
| `cd backend; npm run test:ontology-kernel-platform` | 95 项，95 通过（含上面 3 项与既有 kernel/semantic 套件） |
| `cd backend; npx tsx --test tests/semantic-contract-api.test.ts`（真库） | 3 项通过；其中 300 KB `putObject` 仍 413、200 KB 仍 503，验证「非 saveModel 仍 256 KiB」在真库路径成立 |
| `cd integrations/dsh-workbench; node --test`（除 build-reproducibility，见 §6） | 599 项，598 通过，0 失败 |
| `cd backend; npx tsc --noEmit` | 本次改动文件 0 error（残留 6 个错误全在他人并发改动文件，见 §6） |
| `cd integrations/dsh-workbench; npm run typecheck` | 通过 |

未做：固定实例（3103/3104）未重启，因此没有对运行中的服务做在线验证；上述证据是「宿主 → 临时假上游」与「后端 inject/真库」两层分别验证的，两端阈值常量一致（4 MiB）。

## 5 安全边界

- 4 MiB 只属于 `POST /api/ontology/kernel/commands` 且 `body.kind==='saveModel'` 的请求；同一个 kind 判定函数在后端 Guard、后端信封、宿主三处使用，避免三处漂移。
- 判定时机：宿主在读取并解析 JSON 之后、`fetch` 上游之前；后端在 Nest Guard（读 body 之后、身份绑定/控制器之前）与 `semanticCommand`（服务调用之前）各一次。被拒请求不会调用内核写入，不产生 operation 记录（测试 2 用 fake service 计数证明 0 次调用；宿主测试用 `f.seen` 证明未转发）。
- 413 响应体是契约 JSON：后端 `{message,code:'REQUEST_TOO_LARGE'}`、宿主 `{message:'请求超过 256 KiB。'}`，`Content-Type: application/json`；宿主不会把后端 413 改写成 502。
- 未授权请求仍是 401（Guard 的 Bearer 检查在体积判定之前），已授权但非 `saveModel` 超限才 413；语义路由限流 120 次/分钟（`backend/src/app.ts:397`）继续生效。
- 残余风险：该路由单请求内存上界从 256 KiB 提升到 4 MiB（16×）。考虑到它需要宿主令牌 + 账号/工作区/权限、且是低频管理写，并且 Fastify 对 `Content-Length`/流式字节都按 4 MiB 截断，判定为可接受；若未来要求更低，可改为流式增量解析 `kind` 后再选上限（当前实现是解析后判定，代价是一次最多 4 MiB 的 JSON 解析）。

## 6 未修复 / 需另行派单（超出本次可改范围）

1. **前端仍在 256 KiB 处拒绝 41 对象模型**：`frontend/packages/workbench/src/services/model-contract-validation.ts:133`（常量硬编码 `256*1024`，经 `http-ontology-kernel-service.ts:45` 生效）。本次被明确禁止改 `frontend/**`，所以**官方工作台 UI 保存 294 KB 模型仍会在浏览器端失败**，只是错误从 HTTP 413 变成前端 `Error('模型命令超过 256 KiB…')`。后端/宿主已放行，UI 需要同批把该常量改为 4 MiB 并补单测，否则 issue #97 的用户路径只修了一半。
2. 契约文档 `docs/api/2026-10-30-semantic-service-contract.md:164` 仍写「单次命令 JSON ≤ 256 KB」，应改成「`saveModel` ≤ 4 MiB，其他命令 ≤ 256 KB」。
3. `integrations/dsh-workbench/test/build-reproducibility.test.mjs` 在本机失败（与本次改动无关）：临时 checkout 里 `open …\.local\platform\plugin\client.js: Access is denied`；该文件我未修改，属环境/权限问题，需单独排查。
4. `backend` 的 `tsc --noEmit` 残留 6 个错误在他人并发改动的测试文件（`backend/tests/object-release.test.ts:18`、`backend/tests/ontology-kernel-object-release.test.ts:56`，`PropertyKind` 类型不匹配），不是本次改动引入，按并发约定未触碰。

## 7 复现与回归

```bash
cd backend && npm run test:ontology-kernel-platform     # 95 项（含新增 3 项）
cd backend && npx tsx --test tests/semantic-contract-api.test.ts
cd integrations/dsh-workbench && node --test test/semantic-api-host.test.mjs
cd backend && npx tsc --noEmit
```

线上验证（需在允许重启时执行，本次未做）：经宿主提交 41 对象模型 `saveModel`（HEAD 291,464 B + release）应返回 `state:'committed'`；同一路由 300 KB `putObject` 应 413；4 MiB+1 `saveModel` 应 413 且无 operation 记录。
