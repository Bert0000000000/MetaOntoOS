# 本地首次 dev-login 冷启动 69.5s：根因、起色与修复（GitHub #112）

- 时间：2026-12-01（Asia/Shanghai）
- 代码基线：`842e310d`（工作树内改动，未提交）
- 实例：3103 = 个人运行时宿主（personal dsh gateway），3104 = 平台业务 API，均未重启
- 关联 issue：MetaOntoOS #112「本地首次 dev-login 冷启动 69.5s，第二次 0.57s，UI 易先超时」

## 1 结论（一句话）

69.5s 不是身份/会话冷路径，而是**浏览器跟着 dev-login 的 303 走到的 `/workbench` 上，网关同步等待本项目该账号的 Docker 个人运行时容器首启（实测 80.4s）**；身份登录本身全程被代码限死在 8s/15s 内，热态只有 0.2–0.3s。

修复落在宿主侧（issue 允许的最小范围）：`personalRuntime` 宿主上 `/dev-login` 不再把浏览器直接甩进需要等容器的 `/workbench`，而是 303 到同源进度页 `/metaontoos-platform/auth/dev-login/starting`，进度页轮询同源就绪端点 `/metaontoos-platform/personal-runtime`，就绪后 `location.replace` 进入工作台。第二次起（运行时已热）只多一次 ~158ms 的轮询，落地路径与之前一致。

## 2 证据链：69.5s 落在哪一段

### 2.1 失败链路（代码）

```
GET  http://127.0.0.1:3103/metaontoos-platform/auth/dev-login      (浏览器 / curl -L)
  └─ account-auth-host.mjs  /dev-login → POST 3104 /api/auth/dev-session（host 令牌）
       └─ identity.service.ts devSession → login()：provider token/user + sessions 写入
  └─ 303 Location: http://127.0.0.1:3103/workbench + Set-Cookie
GET  http://127.0.0.1:3103/workbench                                ← 浏览器跟着 303 走这里
  └─ personal-runtime-gateway.mjs:323  const runtime = await pool.ensure(current.owner)
       └─ personal-runtime-pool.mjs  docker run … 再轮询容器内 /run/dsh/runtime.json，
          最多等 readinessTimeoutMs = 90000
```

`pool.ensure` 是「每 owner 串行」的（`personal-runtime-pool.mjs:196` `serialize(key, …)`），所以浏览器在这一步**同步阻塞**，没有任何中间反馈；宿主这一跳就是 issue 里说的「同步等待 runtime ready」。

### 2.2 容器侧实测时间戳（决定性证据）

| 事件 | 时间（UTC） | 距容器启动 |
| --- | --- | --- |
| `docker` 容器 Created | 2026-11-30T16:01:33.571Z | – |
| 容器 `State.StartedAt` | 2026-11-30T16:01:34.677Z | 0.0s |
| 容器内 `dsh web: listening on 172.27.0.2 …`（`docker logs --timestamps`） | 2026-11-30T16:02:49.99 | ≈75.3s |
| 容器内 `/run/dsh/runtime.json` mtime（宿主的就绪判据） | 2026-11-30T16:02:55.115Z | **80.4s** |
| 宿主激活收据 `*.readiness.json` | 本地 2026-12-01 00:02:55 | ≈84s |

即：从 `docker run` 到宿主认可就绪要 80s，容器**启动后 75s 里 `dsh web` 还没监听**。这与 issue 的 69.5s 同一量级，且 `curl -L` 会把 303 一起算进这次导航，所以 69.5s 是「身份 + 303 + 等容器」的合体时长，主项是等容器。

### 2.3 热态分解（当前实例，未重启，实测）

| 请求 | 结果 | 耗时 |
| --- | --- | --- |
| `GET 3103 /metaontoos-platform/auth/dev-login`（不跟随） | 303 → `/workbench`，下发 1 个会话 cookie | 286ms（另一次 323ms / 201ms） |
| `GET 3104 /api/auth/config`（host 令牌） | 200 | 74–518ms |
| `GET 3104 /api/auth/session`（无 cookie） | 401 | 2–20ms |
| `POST 3104 /api/auth/dev-session`（host 令牌 + **Origin=3103**） | 200，`admin@metaontoos.com` | **205–293ms** |
| `POST 3104 /api/auth/dev-session`（Origin=3104 或无 Origin） | 403 `仅允许当前平台的同源操作。` | 1–3ms |
| `GET 3104 /api/shared/state`（无 cookie） | 401 | 1–19ms |
| `GET 3103 /workbench`（带 dev-login 会话） | 200，49 316B HTML（dsh SPA 壳） | 354–407ms |
| `GET 3103 /metaontoos-platform/personal-runtime`（带会话） | 200 `{status:"ready"}` | 158ms |

所有请求都在毫秒级；`dev-session` 205–293ms 已包含 provider 登录 + 校验 + sessions 写入，且被代码硬约束：provider socket `request.setTimeout(8000)`（`backend/src/identity/provider.ts:39`）、宿主上游 `timeoutMs = 15000`（`account-auth-host.mjs:51`）。**69.5s 超出这两个上限一个数量级，身份路径可以排除。**

> 顺带修正一个容易误判的点：直接用 curl 打 3104 若不带 `Origin: http://127.0.0.1:3103` 会得到 403，看起来像「登录失败」；真正的宿主调用总是带当前站点 Origin（`account-auth-host.mjs:191`），不会 403。

### 2.4 已排除的其他假设

- **目录/数据冷路径**：assets 813ms、kernel/models 539ms、semantic/status 442ms，与 69.5s 不同量级，且本次实测 `/workbench` HTML 354ms。
- **DB 连接池/事务**：`dev-session` 热态 205ms；冷态即便首查询冷启动也是秒级，且被 15s 宿主超时截断。
- **宿主超时**（`personal-runtime-server.mjs:45-46` `requestTimeout=30000`、`headersTimeout=15000`）：这是**请求**超时，不限制响应时长，所以 69.5s 不会被它截断；浏览器先超时才是「UI 易先超时」的观感。
- **3103 跑旧构建**：不影响本判断，改动未部署前 3103 上仍是旧行为；本次所有实测都在热态，未重启实例。

## 3 修复（改动范围最小，均在 issue 允许的文件内）

### 3.1 `integrations/dsh-workbench/src/account-auth-host.mjs`（+95/-3）

- 新增只读路由 `/metaontoos-platform/auth/dev-login/starting`（注册进 `routes`），仅当 `personalRuntime === true` 且回环地址时存在；其他情况与 `/dev-login` 一样回 404 `账号接口不存在。`（不暴露自身）。
- 新增 `startingPage(landing, res)`：单文件 HTML（内联样式+脚本，均带每次请求新生成的 `nonce`），`Cache-Control: no-store`，CSP 为
  `default-src 'none'; script-src 'nonce-…'; style-src 'nonce-…'; img-src data:; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'self'`。
  落地地址通过 `JSON.stringify(...)` + `\u003c/\u003e/\u0026` 转义后内联，避免 `</script>` 注入。
- 页面行为：每 1s（未就绪 800ms / 4xx 1.5s）请求同源 `/metaontoos-platform/personal-runtime`（`credentials: 'same-origin'`、`cache: 'no-store'`、单次 `AbortSignal.timeout(20000)`）：
  - `200 && status === 'ready'` → `location.replace(landing)`；
  - `401` → `/login`（会话失效不困住）；
  - 其他 4xx 连续 3 次 → 直接进 `landing`（该站点没有就绪路由时不制造死循环）；
  - 5xx/网络错误 → 继续等；页面上有「已等待 N 秒」计数，150s 后出现「可保持本页继续等待，或改用登录页」的提示。
- `/dev-login` 只改出口：`const arrive = cookies => personalRuntime === true ? redirect(`${currentOrigin}/auth/dev-login/starting`, cookies) : landing(cookies)`；已有有效会话时同样走 `arrive`（仍是单跳）。**非 `personalRuntime` 宿主（含所有测试夹具、普通 dsh 宿主）行为完全不变**，仍是 303 直达 `/workbench`。

### 3.2 `integrations/dsh-workbench/test/account-auth-host.test.mjs`（+82）

新增 `personal()` 夹具（同一 origin 上伪造 `/metaontoos-platform/personal-runtime` 并委托给真实 handler）与 6 个用例：personal 下 303 指向进度页且带会话 cookie；已有会话复用时仍单跳；进度页 200/text-html/no-store、CSP nonce 与 script 一致、含就绪端点与落地地址；运行时未就绪时页面照常 200；恶意 `</script>` 落地地址被转义；非 personal 宿主仍是 404。

## 4 验证

### 4.1 测试与类型

| 命令 | 结果 |
| --- | --- |
| `node --test test/account-auth-host.test.mjs`（cwd `integrations/dsh-workbench`） | **28/28 pass**（22 既有 + 6 新增） |
| `node --test test/*.test.mjs`（`TMP/TEMP` 指向仓库内 `.dsh-tmp-build`） | 622 中 610 pass / 11 fail（见 4.4，均为既有前端 bundle 用例） |
| `npm run typecheck --prefix backend` | 0 error |
| `npm run typecheck --prefix integrations/dsh-workbench` | 0 error（注意该 tsconfig 只含 `src/client.tsx`、`src/framework/**`，`.mjs` 靠 `node --check` + 测试保障） |
| `node --check src/account-auth-host.mjs` | OK |

### 4.2 宿主层行为探针（真实 3104 + 模拟冷启动）

`verification/prod-crosscheck-20261127/round12/probe-cold-login.mjs`（结果：`probe-cold-login.json`），用真实 `createAccountAuthHandler` 接真实 3104，`origin()` 用真实站点源，`personalRuntime: true`，就绪端点模拟 3000ms 冷启动：

```
GET  /auth/dev-login          → 303 http://127.0.0.1:3103/…/auth/dev-login/starting  202ms
GET  /auth/dev-login/starting → 200 text/html                                         2ms
进度页轮询就绪                → 2784ms、10 次轮询后 ready
GET  /auth/session（会话 cookie）→ 200 admin@metaontoos.com                            389ms
13 项断言全部 PASS；「单次重定向本来要阻塞 3000ms，进度页 202ms 就到、2784ms 落地」
```

### 4.3 真浏览器验证（headless Chrome 158 + CDP）

`probe-cold-login-browser.mjs`（结果：`probe-cold-login-browser.json`）：真实 chrome 打开进度页，模拟 4000ms 冷启动，落地为**真实的 3103 工作台**：

```
first paint: 个人工作台正在启动 | 首次启动需要准备本机运行环境，通常 1–2 分钟…已等待 1 秒
landed:      http://127.0.0.1:3103/workbench in 3582ms, data-metaontoos-main=HOME
          正文：工作区 工作台 / 首页 工 工作台操作员 发消息或创建任务…
6 项断言 PASS，0 条 CSP 违规
```

即：带 nonce 的内联脚本在真实浏览器里被接受、能执行轮询、能 `location.replace` 落到工作台并完成 SPA 渲染（HOME 标记与 round11 的 U11-01 一致）。

### 4.4 与本次改动无关的既有失败（如实记录）

`test/*.test.mjs` 全量里 11 个失败全部是同一条 `TypeError: window.setTimeout is not a function`，分布在
`test/data-center-client.test.mjs`（4 个）与 `test/recognition-binding-client.test.mjs`（7 个）；这两个文件都不 import `../src/account-auth-host.mjs`，`data-center-client.test.mjs` 甚至不 import `../src`。属于前端 bundle 在测试内 eval 的既有问题，与本次改动无关。

另外：默认 `%TEMP%` 下还会多 3 个 `test/build-reproducibility.test.mjs` 失败，报
`Failed to write to output file: open …\.local\platform\plugin\client.js: Access is denied.`
（夹具从仓库拷贝出的目录带有沙箱 deny ACE：`Everyone: DeleteSubdirectoriesAndFiles Deny`）。把 `TMP/TEMP` 指到仓库内目录后这 3 个用例通过；该问题是本机 ACL/测试夹具环境问题，不是代码回归。该文件本身把 `src/account-auth-host.mjs` 列进了 `runtimeInputs`，改动后的新文件在 `TEMP` 正常时也能通过。

## 5 影响面与需要同步的断言

1. **`Location` 变了（仅 personal 宿主）**：personal 宿主上 `/dev-login` 现在 303 到 `…/auth/dev-login/starting`，不再是 `/workbench`。因此：
   - `verification/prod-crosscheck-20261127/round11/agent-api11.md:16`（S11-01 断言 `Location = http://127.0.0.1:3103/workbench`）在修复部署后会失败，需要把期望改成进度页地址（浏览器最终仍会到 `/workbench`）；`agent-api11.json`、`agent-ops11.json:93` 同样。
   - issue 里的复现命令 `curl -L … /auth/dev-login` 现在会停在进度页 HTML（200），不再直接拿到工作台页面——这正是 issue 要的「先给启动页」，但任何把该命令当「拿到工作台」的冒烟脚本需要调整。
2. **热态代价**：每次 dev-login 多一次 ~158ms 的同源轮询（本次实测 202ms 出处 → 最后 2ms 页面 + 就绪轮询），端到端仍 <0.6s，与 issue 的 0.573s 同档。
3. **安全边界不变**：两个路由都只在 `personalRuntime` + 回环地址下存在；页面 CSP 收得很紧（`default-src 'none'`，只放行 nonce 脚本/样式与同源 connect）；落地地址做了脚本上下文转义；无 token/cookie 泄露到页面。

## 6 未验证 / 边界（不要当成已修）

- **没有在真冷启动上跑过**：本轮不允许重启 3103/3104，所以「先给进度页、80s 后自动进工作台」的完整体验是用「容器时间戳（80.4s）+ 模拟冷启动的宿主/浏览器探针」证明的，不是真机冷启动实测。部署后建议这样验：`npm run dev:restart` → 第一次打开 `http://127.0.0.1:3103/metaontoos-platform/auth/dev-login`，应立即看到「个人工作台正在启动」并在容器就绪后自动进入；第二次应 <1s 直接进入。
- **冷态下的身份耗时分未单独测**：需要另起一个后端进程（同库同 auth），会写入会话行，本轮只做了热态与代码上界推断。
- **网关自身的 `/workbench` 同步等待没有改**（超出本 issue 允许的文件范围）：直接访问 `/workbench`（非 dev-login 入口）在冷启动时仍会同步等待容器，只有 `/login`-或直接刷新场景会命中那个 503「个人工作台正在恢复」页。
- **宿主路由缺集成测试**：`personal-runtime-gateway.mjs` 把 auth 前缀整段交给 auth handler，本次没有为「进度页在网关上可达」加网关级用例（属于 `test/personal-runtime-gateway.test.mjs` 的范畴，未在允许改动清单里）；用探针（4.2/4.3）覆盖。
- **进度页文案只有中文**，与其他宿主错误文案一致；未做 i18n。
- 改动未提交、未 push；工作树里还有并行 agent 的 `verification/**` 未跟踪文件，未触碰。

## 7 可选后续（不在本次改动内）

1. 启动期预热：`start-personal-runtime.mjs` 里在实例就绪后后台 `pool.ensure(owner)` 一次，把 80s 挪到重启脚本阶段（改 `scripts/` 与宿主启动脚本，需单独验收；本次实测该脚本当前**没有**预热）。
2. 若希望完全保留「dev-login 303 直达 /workbench」契约：在 auth handler 里先做一次 ~600ms 的同源就绪探测，就绪则单跳、否则转进度页（代价：多一次自请求 + cookie 转发）。本次选择了实现更简单的「总是进度页」。
3. 让 `/workbench` 自身在冷启动时也先返回进度页（覆盖非 dev-login 入口），需改 `personal-runtime-gateway.mjs`。

## 8 复现命令

```bash
# 宿主层行为探针（真实 3104，模拟 3000ms 冷启动）
node verification/prod-crosscheck-20261127/round12/probe-cold-login.mjs

# 真浏览器验证（headless Chrome，模拟 4000ms 冷启动，落地真实 3103）
node verification/prod-crosscheck-20261127/round12/probe-cold-login-browser.mjs

# 工作台 HTML 形态（新建会话后直接取 /workbench）
node verification/prod-crosscheck-20261127/round12/probe-workbench.mjs

# 单测 / 类型
cd integrations/dsh-workbench && node --test test/account-auth-host.test.mjs && npm run typecheck
cd ../../backend && npm run typecheck
```
