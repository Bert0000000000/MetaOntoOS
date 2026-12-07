# MetaOntoOS 生产匿名面 / 安全边界交叉验收报告

| 项目 | 内容 |
| --- | --- |
| 目标 | `https://192.144.136.178`（IP 证书，`curl -k`；nginx/1.28.3 (Ubuntu)） |
| 生产 revision | `0fbdaf69f455e48c19239d37bf51dcc15db4dbef`（`/_metaontoos/release.json` 回读，与本地 `git rev-parse HEAD` 一致） |
| 测试类型 | 匿名 / 未登录黑盒安全边界测试 + 只读源码对照（HEAD 同 SHA） |
| 测试时间 | 2026-11-27 18:40–19:38 CST（响应 `Date` 为 GMT，10:56–11:33） |
| 测试者 | 匿名面黑盒测试员（public-audit） |
| 报告路径 | `verification/prod-crosscheck-20261127/public/report.md` |
| 机器可读发现 | `verification/prod-crosscheck-20261127/public/findings.json`（12 条，可 `JSON.parse`） |

## 0 结论摘要

- **总体风险：低。** 未发现认证绕过、未授权数据访问、注入、目录穿越或敏感文件暴露；未发现 P0 / P1。
- 共 12 条发现：**P2 × 1、P3 × 11**。唯一 P2 为未登录可读取 bootstrap 管理员邮箱；其余均为安全加固、配置差异或性能/可观测性问题。
- 正向控制较完整：`Origin` 精确同源校验 + `SameSite=Strict` + `HttpOnly` + `Secure` 会话 Cookie；跨源预检/简单请求/`Origin: null`/无 `Origin` 写请求全部拒绝；伪造 Cookie 全部 401；TLS 1.0/1.1 已禁用；80 端口 308 跳转且无开放重定向；路径穿越、空字节、CRLF、坏 UTF-8 均 400；公开 bundle 无 sourcemap、无密钥、无 `window.__DSH_BOOT__`；生产前端资源哈希与本地同源构建一致。登录失败返回统一 401（对不存在邮箱不泄露存在性）；登录并发计时未观察到认证串行化（P1-04 在本实验分辨率下未获支持，局限见 §2.8）。
- **最严重的 3 条**（按严重度与实际影响排序）：
  1. **PUB-01（P2）** 未登录 `GET /metaontoos-platform/auth/config` 回显 `admin@metaontoos.com`，且响应自认 `bootstrapRequired=false`、`bootstrapAuthorized=false`——属产品代码缺陷，可直接用于钓鱼/社工定位管理员。
  2. **PUB-07（P3）** 未认证 catch-all 把**所有**未知路径（含不存在 API、`/.env`、`/.git/config` 探测）统一返回 401 JSON，真实 404 语义被掩盖，削弱监控与客户端错误处理；安全上略有隐藏路由的正面作用，但属可观测性/契约缺陷。
  3. **PUB-02（P3）** 全站无 `Strict-Transport-Security`；当前 IP 直访按 RFC 6797 不生效，但**域名接入前必须补齐**，否则首次访问可被降级/剥离（升级为域名上线阻断项）。

> 说明：P3 条目的相对排序按“现网可利用性 + 运维影响”给出，不代表严重性升级。P0/P1 为空是**本报告 12 条发现**的结论，不是省略；lead 侧编号 P1-04 指“认证串行化”假设，本报告 §2.8 用 3 次真实登录计时检验，未获支持（实验局限见该节）。

## 1 范围、方法与边界

### 1.1 范围（对应任务的 8 类）

1. 基础可用性与响应头（`/`、`/login`、`/workbench`、`/website`、`release.json`、`robots.txt`、`sitemap.xml`、`favicon.ico`、不存在路径）。
2. TLS：证书链/SAN/有效期、TLS 1.0/1.1、HTTP→HTTPS、80 端口行为。
3. 认证边界：未登录访问、伪造/过期/篡改 Cookie、登录异常请求、Cookie 标志、logout 幂等。
4. CSRF/CORS：预检、简单请求、`Origin: null`、无 `Origin` 写请求、错误信息泄露。
5. 方法与路由：HEAD/OPTIONS/PUT/DELETE/PATCH/TRACE、路径穿越/双重编码/大小写/尾斜杠、目录列举、敏感文件、统一错误。
6. 静态资源一致性：首页引用的 JS/CSS、revision/build 标识、sourceMappingURL、`__DSH_BOOT__` 敏感字段。
7. 多实例/缓存一致性：query、Host、`X-Forwarded-*`、release.json 与首页是否同版本。
8. 登录限流：无效登录连续请求的速率限制与响应差异（任务上限 5 次；lead 后续授权补充 3 次真实无效凭据用于 401 补证与 P1-04 计时，总 POST 8 次）。

### 1.2 方法与环境

- 工具：`curl 8.13.0 (Schannel)`、`openssl 3.5.7`（Git for Windows）、`node v26.3.0`、Windows PowerShell 5.1。
- 方式：全程 `curl -sk`（IP 证书必须跳过校验）；每类探针落盘原始 `.hdr` / `.body`，汇总为 CSV/JSON；关键结论用源码只读对照（`integrations/dsh-workbench/src/*`、`infra/tencent/install_runtime.py`）解释“为什么”。
- 未使用浏览器自动化（无 DOM/JS 执行环境）；HTTP/2 结论来自 `openssl s_client` 的 ALPN，而非 curl（Schannel 构建不支持 `--http2`）。
- **登录 POST 配额**：严格总计 8 次，全部有记录。前 5 次用于异常请求边界：3 次因 PowerShell 5.1 向 `curl -d` 传 JSON 时吞掉双引号，实际发送的是非法 JSON（服务端 400「账号请求必须是有效JSON对象。」），**不构成凭据尝试**；2 次用于 CSRF 校验（无 Origin / 跨源 Origin，403）。后 3 次为 lead 于 19:30 明确授权（裁决 B）的真实无效凭据尝试（保留域 `example.invalid` + 固定占位密码，不猜真实账号），采用 UTF-8 文件 + `--data-binary @body.json` + 同源 `Origin`/`Referer`，其中 1 次单发、2 次严格并发，用于补证「错误凭据 → 401」与 P1-04 认证串行化计时（见 §2.8、附录 A）；出现 429 即停止的约束未触发。合计：畸形/跨源 5 次 + 真实凭据尝试 3 次 = 8/8，未超任务上限（真实凭据 ≤5）。
- 全部“写”操作仅为：`POST /auth/logout`（清 Cookie）与上述 8 次 `POST /auth/login`；未调用 `initialize`、未创建账号、未上传/保存/发布、未改动数据库、未做 DoS/压力测试。
- 仓库工作树核对：`git status --porcelain` 仅 `?? verification/prod-crosscheck-20261127/`；未修改任何已有文件，未 `git add/commit`，HEAD 未变。

### 1.3 结果分级口径

| 级别 | 含义 |
| --- | --- |
| P0 | 可直接接管/大规模数据泄露，立即阻断 |
| P1 | 高概率可利用或高风险配置，需尽快修复 |
| P2 | 明确缺陷/信息泄露，需排期修复 |
| P3 | 加固建议、配置差异或低影响问题 |

类别字段：`product-defect`（产品代码/路由设计缺陷）、`config-difference`（部署/nginx 配置差异）、`hardening`（纵深防御加固建议）。

## 2 逐项结果

### 2.1 基础可用性与响应头

| 路径 | 状态 | Content-Type | 长度 | 关键头 / 备注 |
| --- | --- | --- | --- | --- |
| `/` | 200 | `text/html; charset=utf-8` | 934B | `Cache-Control: no-store`、`nosniff`、`X-Frame-Options: SAMEORIGIN`、`CSP: frame-ancestors 'self'`；无 HSTS/Referrer-Policy/Permissions-Policy |
| `/login` | 200 | 同上 | 934B | 与 `/` 字节相同（SPA 壳） |
| `/website` | 200 | 同上 | 934B | 同上 |
| `/workbench`（无 Accept） | 401 | `application/json; charset=utf-8` | 72B | `{"code":"UNAUTHORIZED","message":"请登录后访问个人工作台。"}` |
| `/workbench` + `Accept: text/html` | 303 | — | 0B | `Location: /login`，`Cache-Control: no-store`、`Referrer-Policy: no-referrer` |
| `/_metaontoos/release.json` | 200 | `application/json` | 56B | `ETag: "6b094ec1-38"`、`Last-Modified: Fri, 27 Nov 2026 09:34:57 GMT`、`Cache-Control: no-store`、`Accept-Ranges: bytes`；无 nosniff/XFO/Referrer |
| `/robots.txt` | 401 | `application/json; charset=utf-8` | 72B | 非 404/200（PUB-06） |
| `/sitemap.xml` | 401 | 同上 | 72B | 同上 |
| `/favicon.ico` | 401 | 同上 | 72B | 同上 |
| `/website/favicon.svg` | 200 | `image/svg+xml` | 269B | 公开可用，但未被 HTML 引用 |
| `/this-path-should-not-exist-abc123` | 401 | 同上 | 72B | catch-all 认证门（PUB-07） |
| `/metaontoos-platform/auth/` | 404 | 同上 | 38B | `{"message":"账号接口不存在。"}` |

- `Server` 头所有响应均为 `nginx/1.28.3 (Ubuntu)`，包括 nginx 级 400/405 错误页（PUB-03）。
- 安全头按响应类型分层（PUB-04）：200 HTML/JS/CSS 有 `nosniff + XFO + CSP + no-store`；应用 JSON 错误有 `no-store + nosniff + Referrer-Policy: no-referrer`，**无 XFO/CSP**；`release.json` 仅 `no-store`；308 与 nginx 错误页**无任何安全头**。
- 缓存：应用页面/资源一律 `no-store`，内容哈希命名的 JS/CSS 也不缓存（PUB-08）。
- `release.json` 支持 `Range`（`bytes=0-9` → 206，10B），但对 `If-None-Match`/`If-Modified-Since` 始终 200（不返 304）。
- Content-Type 正确，无 MIME 嗅探迹象；`X-Powered-By` 不存在。

### 2.2 TLS / 证书 / 80 端口

| 项目 | 结果 |
| --- | --- |
| 叶子证书 | `subject` 空；issuer `C=US, O=Let's Encrypt, CN=YE2`；SAN（critical）仅 `IP Address:192.144.136.178` |
| 有效期 | `notBefore Nov 25 21:21:34 2026 GMT` / `notAfter Dec  2 13:21:33 2026 GMT`（7 天） |
| 序列号/指纹 | serial `060C5A21DCE84FD563C27DD39CCB78FFC0F8`；SHA-256 `BD:02:2E:C9:0F:26:43:A1:30:E2:97:02:34:53:32:93:4E:A2:84:C2:EF:1F:6C:DB:4B:A9:98:EF:BC:D7:9D:CF` |
| 链 | leaf → `YE2` → `Root YE` → `ISRG Root X2` → `ISRG Root X1`；`Verify return code: 0 (ok)` |
| TLS 1.2 | 通，`ECDHE-ECDSA-AES256-GCM-SHA384` |
| TLS 1.3 | 通，`TLS_AES_256_GCM_SHA384` |
| TLS 1.0 / 1.1 | 在 `-seclevel 0` 下仍被服务端拒绝：`tlsv1 alert protocol version` / `SSL alert number 70`（已禁用，正向） |
| ALPN | 仅 `http/1.1`：`-alpn h2` 时服务端返回 `tlsv1 alert no application protocol`（alert 120），未协商 h2（PUB-12）；证据 `evidence/tls/alpn_h2.txt` |
| OCSP | `OCSP response: no response sent`（未装订；短周期 LE 证书可接受） |
| 80 端口 | 任意路径 308 → `https://192.144.136.178/<原 path+query>`；`Host: evil.example`、`X-Forwarded-Proto: https` 均不改变；POST 也 308 且保留方法与目标路径 |
| ACME 续期 | `http://IP/.well-known/acme-challenge/test-token-abc` → 404 nginx（**未**被 308 拦截，说明 :80 有独立 challenge location）；同路径 :443 → 401 应用门 |
| HSTS | **无**（PUB-02） |

证据：`evidence/tls/leaf_summary.txt`、`s_client_default.txt`、`proto_tls1_sec0.txt`、`proto_tls1_1_sec0.txt`、`proto_tls1_2.txt`、`http80_root_headers.txt`；`evidence/edge/http80_acme.hdr`、`http80_post.hdr`。

### 2.3 认证边界

| 场景 | 结果 |
| --- | --- |
| 未登录 `/workbench`（非 HTML 客户端） | 401 JSON 72B；响应体固定 `UNAUTHORIZED` |
| 未登录 `/workbench`（`Accept: text/html`） | 303 `/login`（浏览器语义；与非 HTML 客户端不同，报告须区分） |
| `GET /auth/session` | 401 `{"message":"请登录后访问工作区。","code":"UNAUTHORIZED"}`（66B） |
| `GET /auth/accounts` | 401 同文案 66B |
| 伪造 Cookie（随机、假 JWT、`' OR 1=1--`、4096B、同名双 Cookie） | 对 `/auth/session` 与 `/workbench` 全部 401，无差异；未见注入/解析异常 |
| `POST /auth/logout` 无 Origin | 403 `{"message":"仅允许当前页面的同源操作。"}` |
| `Origin: null` | 403 `UNTRUSTED_ORIGIN` |
| 同源 Origin + `application/json` + `{}` | 200 `{"ok":true}`，`Set-Cookie: metaontoos_session=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0; Secure`；重复调用仍 200（幂等） |
| 畸形 JSON `{bad` / 数组 `[1,2]` | 400 `{"message":"账号请求必须是有效JSON对象。"}` |
| 无 Content-Type / `text/plain` | 415 `{"message":"请使用JSON账号请求。"}` |
| 1MB body | 413 `{"message":"提交内容超过允许大小。"}`（`100 Continue` 后 413；nginx `client_max_body_size 32m`） |
| Origin 变体（`https://IP:443`、`:444`、`https://IP.`、`HTTPS://IP`、`http://IP`） | 全部 403；仅精确 `https://192.144.136.178` 放行 |
| `/workbench` 带 `Authorization`（空 Bearer / `Bearer abc` / Basic） | 400 `{"code":"CALLER_IDENTITY_FORBIDDEN",...}`（103B）；`/auth/session` 带 Bearer 仍 401 |
| `GET /auth/enter` | 403 `{"code":"PERSONAL_RUNTIME_UNAVAILABLE",...}`（106B） |
| `GET /preview-entry` 无 token | 401 catch-all 72B |
| `GET /preview-entry?token=`（空/JWT 形/2000 字符/重复/`' OR 1=1--`） | 400 `{"code":"NATIVE_TOKEN_FORBIDDEN",...}`（100B）；与 HEAD 源码 `personal-runtime-gateway.mjs:155` 一致，非缺陷 |
| `POST /auth/login` 真实无效凭据（3 次：单发 1 + 并发 2） | 401 `{"message":"请登录后访问工作区。","code":"UNAUTHORIZED"}`（66B）；无 `Set-Cookie`、无 `Retry-After`、无 `RateLimit-*`；未回显所测邮箱是否存在（仅测不存在邮箱） |

登录异常请求记录（8 次全部 POST）见附录 A。Cookie 的 `HttpOnly/Secure/SameSite=Strict/Path=/` 在删除路径正确，未设 `Domain`；未使用 `__Host-` 前缀（PUB-09）。登录成功后的 Set-Cookie 全量标志未能观察（无有效账号，禁止猜密码）。3 次真实无效凭据均返回统一 401 文案，对**不存在的邮箱**未泄露其存在性（正向）；已存在邮箱的错误密码路径未测，不能外推为完全防枚举。未出现 429（并发计时见 §2.8）。

### 2.4 CSRF / CORS / 错误信息

| 探针 | 结果 |
| --- | --- |
| `OPTIONS /auth/login`（evil Origin + ACRM） | 403 `UNTRUSTED_ORIGIN` |
| `OPTIONS /auth/login`（同源 Origin） | 405 |
| `GET /auth/session` + evil Origin | 403 |
| `GET /workbench` + evil Origin | 403 94B |
| `GET /website/assets/index-ZJT_bcIJ.js` + evil Origin | 403 94B（静态资源也受 Origin 门约束） |
| `Sec-Fetch-Site: cross-site` | 403 `UNTRUSTED_ORIGIN` |
| `Origin: null`（logout） | 403 |
| 无 Origin 写请求（logout） | 403 |
| 任何响应 `Access-Control-Allow-*` | **0 个**（不支持跨源读取） |
| 错误体 | 统一中文 JSON（`{"code":...,"message":...}` 或仅 `message`），无堆栈、无文件路径、无版本号、无 SQL/框架细节 |

错误信息整体克制；唯一版本信息来自 nginx 错误页页脚（PUB-03），不是应用错误体。

### 2.5 HTTP 方法与路由

| 方法/路径 | `/` | `/workbench` | `/auth/session` | `/auth/login` | 静态 JS |
| --- | --- | --- | --- | --- | --- |
| GET | 200 | 401（HTML Accept→303） | 401 | 405 | 200 |
| HEAD | 200 | 401 | 403 | 403 | 200 |
| OPTIONS | 405 | 401 | 403 | 403 | 403（evil Origin）/405（无 Origin 未单独测） |
| PUT/DELETE/PATCH | 405 | 401 | 403 | 403（未单独测） | 405 text/plain 0B |
| POST | — | 401 | 403 | 受配额限制 | 405 |
| TRACE | 405 nginx HTML 166B | — | — | 405 nginx | — |

- 405 无 `Allow` 头（PUB-10）；HEAD/OPTIONS 在认证/来源校验之后才到路由，导致与 GET 状态不一致。
- 路径处理：

| 探针 | 结果 |
| --- | --- |
| `/..%2f..%2fetc/passwd`、`/%2e%2e%2f%2e%2e%2fetc%2fpasswd`、`/website/..%2f..%2f..%2fetc%2fpasswd` | 400 nginx HTML 166B |
| `/..%252f..%252fetc%252fpasswd`、`/website/%2e%2e/%2e%2e/etc/passwd` | 401 catch-all |
| `/website/..%5c..%5c..%5cwindows%5cwin.ini` | 400 JSON `INVALID_REQUEST_TARGET` 100B |
| `/website/assets/...js%00.png`、`/workbench%0d%0aX-Injected:%201` | 400（前者 nginx HTML，后者 `INVALID_REQUEST_TARGET` 100B） |
| `/workbench/%C3%28` | 400 `INVALID_REQUEST_TARGET` |
| `//etc/passwd` | 400 `INVALID_REQUEST_TARGET` 100B |
| `/website//assets/index-ZJT_bcIJ.js` | 404 |
| `.env`、`assets/*.map`、`/website/assets/`（目录） | 404 text/plain 空，无目录列举 |
| `/.git/config`、`/.env`、`/Dockerfile`、`/docker-compose.yml`、`/package.json`、`/server-status`、`/actuator/health`、`/metrics`、`/swagger`、`/graphql`、`/backup.zip` | 全部 401 catch-all（未发现暴露） |
| 大小写：`/WORKBENCH`、`/WorkBench`、`/WEBSITE/assets/...`、`/Website/Login` | 401 catch-all（大小写敏感） |
| 尾斜杠：`/workbench/` | 401；`/website/ai-settings` 与 `/ai-settings/` → 303 `/workbench` |
| 未知 API：`/api/*`、`/metaontoos-platform/{data,knowledge,semantic,ontology}-api/*`、`/metaontoos-platform/health|metrics|version|brand|dsh-update` | 全部 401 72B（认证门先于 404） |
| `/metaontoos-platform/auth/nope`、`/auth/session/` | 404 38B `{"message":"账号接口不存在。"}` |
| `/website` 内不存在资源 | 404 text/plain（如 `sourcemap_css.hdr`） |
| `OPTIONS *` | curl 000（不支持） |

### 2.6 静态资源一致性与构建标识

| 资源 | 状态 | 大小 | SHA-256 |
| --- | --- | --- | --- |
| `/website/assets/index-ZJT_bcIJ.js` | 200 `text/javascript` | 189928B | `4cd4ae37…7cfee5` |
| `/website/assets/index-BxBpplBm.css` | 200 `text/css` | 38617B | `8d7dd527…c15949` |
| `/website/brand/huntian-icon.svg` | 200 `image/svg+xml` | 250794B | 归一化 CRLF 后 `a02397e1…68ee` |
| `/website/brand/huntian-wordmark.svg` | 200 | 290560B | — |
| `/website/favicon.svg` | 200 | 269B | — |
| 页面引用的其它资源 | 无（HTML 仅 3 个引用；CSS `url()` 0 个；bundle 内 `assets/`、`brand/` 引用 0 个） | — | — |

- 首页 934B（CRLF），本地 `frontend/apps/website/dist/index.html` 918B（LF），前 14 行 CRLF、第 15 行 `noscript` 为 `CR CR LF`（多一裸 CR）；**内容逐字相同**。生产 JS/CSS 字节与本地一致；icon 生产 250794B vs 本地 250092B，CRLF 归一化后哈希相同。
- `release.json` revision = `0fbdaf69f455e48c19239d37bf51dcc15db4dbef` = 本地 HEAD；`release.json` 的 `Last-Modified` 为 `Fri, 27 Nov 2026 09:34:57 GMT`。
- 本地 `frontend/apps/website/dist` **未被 git 跟踪**（`git ls-files` 为空），因此“构建一致”是强间接证据（同源构建产物逐字节/归一化哈希一致），**不是**密码学证明。
- 公开 bundle 扫描（`evidence/bundle-scan.json`，脚本 `evidence/scripts/bundle-scan.mjs`）：`sourceMappingURL=0`、`__DSH_BOOT__=0`、`__DSH_=0`、revision 字面量 0、buildId 0、JWT 样式 0、AWS/私钥 0、`sk-` 0、`VITE_/SUPABASE_/NEO4J_/DATABASE_URL` 0、`127.0.0.1|localhost` 0；只出现 3 个平台路径：`/metaontoos-platform/auth`、`/preview-entry`、`/auth/enter`。
- 公开 bundle 可见的登录逻辑：`preview` 模式表单 POST `/preview-entry`；`account` 模式调用 `/auth/config|login|session|logout|accounts|initialize`，成功后表单 POST `/auth/enter`；`credentials: same-origin`、`cache: no-store`、`Accept: application/json`；错误映射含 429 / `RATE_LIMITED` / `OVER_REQUEST_RATE_LIMIT` → “请求过于频繁，请稍后重试。”、`INVALID_CREDENTIALS` → “邮箱或密码不正确…”。公开 bundle 不给 auth 端点追加查询串，故 PUB-11 当前无客户端影响。
- **workbench bundle（含 `window.__DSH_BOOT__`）因 401 无法获取，未验证**；公开面未见 `__DSH_BOOT__`。

### 2.7 多实例与缓存一致性

| 探针 | 结果 |
| --- | --- |
| 10× `GET /release.json` | body/ETag（`"6b094ec1-38"`）/Last-Modified 完全一致；body SHA-256 一致 |
| 20× `GET /auth/session` | 全部 401；耗时 min/avg/max = 0.036/0.044/0.057s；无 `RateLimit-*`/`Retry-After` 头 |
| 静态资源带 query（`?x=1`） | 200，同长度，`Cache-Control` 仍 `no-store` |
| `X-Forwarded-Host: evil.example`、`X-Forwarded-Proto: http` 对 release.json | 无影响 |
| `X-Forwarded-For/Forwarded/X-User-Id/X-Workspace-Id` 对 `/workbench` | 仍 401（nginx 在边缘丢弃这些头，应用层看不到） |
| `Host: 192.144.136.178:8080` / `:443` | 200（nginx `$host` 去端口后匹配） |
| `Host: evil.example` / `localhost` | curl 000，连接被 444 关闭（无虚拟主机泄露） |
| 条件请求（真实 ETag/Last-Modified） | 仍 200，无 304（release 与 JS 均如此） |
| gzip/br（JS、release） | 无 `Content-Encoding`，无压缩 |

结论：可见面 10×/20× 完全一致，**未发现多实例不一致**；但单 IP 无法证明后端实例数量，也无法验证会话在实例间的粘性（需登录后跨实例验证，超出匿名范围）。`release.json` 与首页资源版本一致。

### 2.8 登录限流与认证串行化（P1-04 计时实验）

**结论：不存在账号的登录失败 → 401 已补证；429 阈值未触发、未实测；并发计时未观察到认证串行化（P1-04 在本实验分辨率下未获支持）。**

- 真实无效凭据 3 次（保留域 `audit-probe-20261127@example.invalid`，固定占位密码，不猜真实账号；UTF-8 文件 + 同源 `Origin`/`Referer`）全部返回 **401**，响应体统一为 `{"message":"请登录后访问工作区。","code":"UNAUTHORIZED"}`（66B），响应头含 `Cache-Control: no-store`、`X-Content-Type-Options: nosniff`、`Referrer-Policy: no-referrer`；**无 `Set-Cookie`、无 `Retry-After`、无 `RateLimit-*`**。需说明：该邮箱不在账号表中，实际走 `backend/src/identity/service.ts:98-99` 的“账号不存在 → unauthorized”分支，**未进入密码校验/provider**；因此本项验证的是“不存在账号的失败语义”，不是“已存在账号的密码错误文案”（后者无有效账号，禁止猜密码）。文案未出现“邮箱或密码不正确”类提示（bundle 虽有 `INVALID_CREDENTIALS` 映射，实测为 `UNAUTHORIZED`）；对不存在的邮箱未泄露其存在性，但已存在邮箱路径未测，不能外推为完全防枚举。
- **P1-04 并发计时**（脚本 `evidence/scripts/login-concurrency-probe.mjs`，`node:https`，`agent:false` 每请求新建连接，`rejectUnauthorized:false`；先单发 1 次记基线，再严格并发 2 次；原始数据 `evidence/auth-invalid/login-concurrency.json`）：

| 请求 | 状态 | 耗时 (ms) | 起始 (ms，相对) | 结束 (ms，相对) |
| --- | --- | --- | --- | --- |
| single（基线） | 401 | 41.7 | 0.0 | 41.7 |
| pair-a（并发） | 401 | 35.1 | 0.0 | 35.1 |
| pair-b（并发） | 401 | 45.1 | 1.0 | 46.1 |

  - 并发对：`startsDelta=1.0ms`、`wallClock=47.4ms`、两请求重叠 `34.2ms`。
  - 判定：并发两请求的 wall clock（47.4ms）≈ 单请求基线（41.7ms），两者在 34.2ms 区间内同时进行；**未出现“单请求 t、并发约 2t”或“第二个明显等待”的串行化特征**。若存在全局串行化，预期第二个请求约 76–83ms 完成，实测 45.1ms，不支持 P1-04。
  - 局限：仅 1 轮并发共 3 次请求；登录往返本身仅 ~40ms，内部串行化若小于约 5ms 无法分辨；`agent:false` 使两请求各自 TLS 握手，握手抖动也是噪声源。更关键的是：该邮箱不存在，`backend/src/identity/service.ts:98-99` 查询账号后**直接 `unauthorized()`，未调用 provider 登录**；因此本实验覆盖的是“DB 事务 + 网络”路径，而非 provider 认证路径。`transaction()` 入口对 workspaces 行执行 `select ... for update`（`service.ts:42-47`），理论上存在行锁级串行化，但 40ms 网络/TLS 噪声会掩盖毫秒级锁等待，本次也未刻意制造锁竞争。结论按“本实验分辨率下未观察到”记录，不绝对化；P1-04 若指 provider 或 identity resolve 层，需有效账号/内部观测才能验证。
  - 复现注意：该脚本会再发 3 次登录（**已执行，勿随意重跑**，避免触发/耗尽限流配额）。

- **限流实现（只读源码口径，未实测 429）**：`backend/src/app.ts` 的 `IdentityController.login` 在 `authBody` 校验后调用 `limit('login', email)`；`limit()` 用 `sha256(email.trim().toLowerCase())` 为键，60s 固定窗口计数，`count>8` 抛 `DomainError('请求过于频繁，请稍后重试。', 429, 'RATE_LIMITED')`，成功登录会清零；`attempts` Map 总量 ≥1000 且出现新键时直接 429。因此同一邮箱 60s 内第 9 次尝试才会触发 429；本次 3 次真实尝试计数=3（此前 3 次畸形 JSON 在 `authBody` 之前失败、2 次 403 在 trust 层失败，均不计入），未触发 429 属预期。
- **设计观察（非 finding，未做 DoS 实测）**：限流键只有邮箱哈希、**无 IP/设备维度**——理论上他人可对任意已知邮箱制造最多 60s 的临时锁定（连续 9 次失败），或同一来源轮换邮箱绕过按邮箱的限流；建议评估是否加入 IP/设备维度或失败退避。本次边界禁止 DoS/压力测试，未验证实际影响。
- 旁证：20× `GET /auth/session` 无 429、无速率头；但 session 与 login 是不同端点，不能外推。审计日志无访问权限，登录失败是否产生审计事件**未验证**。

## 3 发现清单

| ID | 级别 | 类别 | 标题 | 影响摘要 |
| --- | --- | --- | --- | --- |
| PUB-01 | P2 | product-defect | 未登录可读 bootstrap 管理员邮箱 | 钓鱼/社工定位；匿名信息泄露 |
| PUB-02 | P3 | hardening | 全站缺 HSTS | 域名接入后 SSL stripping 风险 |
| PUB-03 | P3 | config-difference | Server/错误页泄露 nginx 精确版本 | 指纹匹配成本降低 |
| PUB-04 | P3 | product-defect | 安全响应头按类型分层不一致 | 纵深防御缺口；低可利用性 |
| PUB-05 | P3 | hardening | CSP 仅 frame-ancestors | XSS 缓解有限 |
| PUB-06 | P3 | config-difference | robots/sitemap/favicon 返回 401 | SEO/运维语义异常 |
| PUB-07 | P3 | product-defect | 401 catch-all 掩盖 404 | 可观测性/客户端错误处理退化 |
| PUB-08 | P3 | config-difference | 哈希资源 no-store、无压缩、无 304 | 重复传输，弱网体验差 |
| PUB-09 | P3 | hardening | Cookie 未用 `__Host-` 前缀 | 子域覆盖风险（当前低） |
| PUB-10 | P3 | product-defect | 405 缺 Allow；HEAD/OPTIONS 与 GET 不一致 | 协议合规/SDK 误判 |
| PUB-11 | P3 | product-defect | auth 端点拒绝任意 query（400） | 监控/SDK 拼参即失败 |
| PUB-12 | P3 | config-difference | IP-only 7 天证书、无 stapling、无 h2 | 续期/域名迁移/性能运维风险 |

每条的命令、原始响应片段、期望/实际、复现性、影响与修复建议见 `findings.json`；关键原始证据见 §6。

### 3.1 最严重 3 条（展开）

**PUB-01（P2）匿名读取 bootstrap 管理员邮箱**

```bash
curl -sk https://192.144.136.178/metaontoos-platform/auth/config
# 200 {"mode":"account","bootstrapRequired":false,"bootstrapEmail":"admin@metaontoos.com","bootstrapAuthorized":false,"personalRuntime":true}
```

源码 `integrations/dsh-workbench/src/account-auth-host.mjs:36-38` 对 `bootstrapEmail` 做 `text(...)` 投影且未按 `bootstrapRequired/bootstrapAuthorized` 分支，故即使未启用 bootstrap 也回显。建议仅 `bootstrapAuthorized=true` 时返回邮箱；否则 `null`。该邮箱本身即匿名可读，故本报告未脱敏（作为证据）。

**PUB-07（P3）catch-all 401 掩盖 404**

```bash
curl -sk -D - https://192.144.136.178/api/nonexistent-xyz
# 401 {"code":"UNAUTHORIZED","message":"请登录后访问个人工作台。"}
```

`/.git/config`、`/.env`、`/server-status` 等同样 401。安全上隐藏了路由是否存在（轻微正面），但监控无法用状态码区分“路由错误”和“未登录”，第三方客户端也会把 401 当作“需要登录”。建议至少让未知路由返回 404，或在 401 响应体加可区分的 `code`（如 `ROUTE_NOT_FOUND`），并在内部日志记录命中路由。

**PUB-02（P3）缺 HSTS**

```bash
curl -skI https://192.144.136.178/ | findstr /I strict-transport-security
# 无输出
```

nginx 模板（`infra/tencent/install_runtime.py:9-58`）无 HSTS；80 端口仅 308。当前 IP 直访时浏览器按 RFC 6797 不执行 IP 的 HSTS，故现网影响有限；**域名上线前**必须加 `Strict-Transport-Security: max-age=31536000`（是否 `includeSubDomains`/preload 需单独评审），否则首次访问仍可被降级。

## 4 正向控制（做得好的部分）

1. **CSRF 防护强**：写请求要求精确同源 `Origin`；`Origin: null`、跨源、`http://` 方案、`:443`/`:444`/尾点/大写 scheme 全部 403；`SameSite=Strict` + `HttpOnly` + `Secure` + `Path=/`；无 `Access-Control-Allow-*`。
2. **会话伪造无效**：5 类伪造 Cookie（随机/JWT/SQLi/超长/双同名）全部 401，无差异；未见解析异常或错误回显。
3. **边缘防伪造**：nginx `proxy_pass_request_headers off` + 白名单，`X-Forwarded-*`/`Forwarded`/`X-User-*` 在边缘被丢弃，应用层无法被头注入；`Host` 非法直接 444。
4. **路径安全**：穿越（明文/单重/双重编码）、反斜杠、空字节、CRLF、坏 UTF-8 全部 400；`.env`/`.git`/备份文件/目录列举未暴露；`/website` 前缀外 404 语义由 catch-all 承担（但见 PUB-07）。
5. **错误信息克制**：统一 JSON，无堆栈/文件路径/SQL/版本；404/405/413/415 语义正确；1MB body 被 413 拒绝。
6. **TLS 基线正确**：TLS 1.0/1.1 禁用；TLS 1.2/1.3 强套件；证书链验证通过；80→HTTPS 308 且无开放重定向；ACME challenge 路径独立于 308。
7. **静态面干净**：无 sourcemap、无 `window.__DSH_BOOT__`、无密钥/JWT/内部地址；生产 JS/CSS 与本地构建逐字节一致；release.json 与 HEAD 一致。
8. **一致性**：10× release.json、20× session 响应完全稳定；静态资源带 query 不影响内容。
9. **登录失败语义**：3 次真实无效凭据统一 401（`UNAUTHORIZED`，66B），无 `Set-Cookie`、无 `Retry-After`；对不存在的邮箱不泄露存在性（已存在邮箱路径未测）。限流按邮箱 9 次/60s（源码口径，未实测 429）。

## 5 未验证 / 无法验证

| 项 | 原因 | 影响 |
| --- | --- | --- |
| 登录失败 429 阈值与审计事件 | 3 次真实尝试均 401，未达代码阈值（9 次/60s/邮箱）；无日志访问权 | 401 文案已验证；429 与审计未验证 |
| 成功登录后的 Set-Cookie 全量标志 | 无有效账号（禁止猜密码） | 仅验证了 logout 删除路径的标志 |
| 认证后业务 API 的 RLS/字段掩码 | 匿名范围外 | 授权正确性未验证 |
| workbench bundle 的 `window.__DSH_BOOT__`/配置 | `/workbench` 401，bundle 不可获取 | 敏感配置注入未验证 |
| 后端实例数与跨实例会话一致性 | 单 IP、无内部访问 | 仅证明可见面一致 |
| 生产二进制与 HEAD 的密码学一致性 | dist 未 git 跟踪 | 间接证据（哈希一致） |
| 浏览器信任库对 IP 证书的接受度 | 仅 openssl 验证 | 部分浏览器对 IP SAN 有额外限制 |
| OCSP stapling 的客户端影响 | 未装订 | 握手时延/隐私（低） |
| 限流键维度（仅邮箱、无 IP/设备） | 仅源码对照，未做 429 实测 | 设计观察，非缺陷（见 §2.8） |
| 认证串行化的内部实现（P1-04） | 3 次登录计时的分辨率/路径限制 | 登录失败路径未观察到；内部 identity resolve 未验证 |

## 6 证据索引

所有路径相对 `verification/prod-crosscheck-20261127/public/`。

```
public/
├─ report.md
├─ findings.json
└─ evidence/
   ├─ probe-matrix.csv                 # 50 路径状态/CT/长度/body 前缀
   ├─ asset-consistency.json           # 首页引用资源的 200/大小/哈希
   ├─ bundle-scan.json                 # 公开 bundle 敏感字面量计数
   ├─ headers/                         # 11 类响应头矩阵 + 关键 .hdr/.body
   │  ├─ header-matrix.csv
   │  ├─ html_200_root.hdr|.body
   │  ├─ js_200_asset.hdr|.body
   │  ├─ css_200_asset.hdr|.body
   │  ├─ json_200_release.hdr|.body
   │  ├─ json_401_workbench.hdr|.body
   │  ├─ json_403_origin.hdr|.body
   │  ├─ json_404_auth.hdr|.body
   │  ├─ json_405_login_get.hdr|.body
   │  ├─ json_415_logout.hdr|.body
   │  └─ html_308_http.hdr|.body
   ├─ tls/                             # 证书、链、协议、80 跳转
   │  ├─ leaf_summary.txt / leaf_full.txt / cert0..3.pem
   │  ├─ s_client_default.txt
   │  ├─ proto_tls1_sec0.txt / proto_tls1_1_sec0.txt / proto_tls1_2.txt / proto_tls1_3.txt
   │  ├─ alpn_h2.txt                    # 仅 h2 时 alert 120 no application protocol
   │  └─ http80_root_headers.txt|body.txt
   ├─ auth/                            # 登录异常 5 次、logout、伪造 Cookie、20×session
   │  ├─ r1_baseline_sameorigin.* … r5_cross_origin.*
   │  ├─ logout_sameorigin_json.hdr|.body / logout_repeat.* / logout_nocookie.* / logout_nullorigin.*
   │  ├─ cookie_forged_{random,jwt,sql,long}.body / cookie_two_cookies.body
   │  └─ gesession_burst_1..20.hdr
   ├─ auth-invalid/                    # 3 次真实无效凭据 + 并发计时（P1-04）
   │  ├─ login-invalid.body.json       # UTF-8 请求体，sha256 f839044c…41e637
   │  ├─ single.hdr|.body / pair-a.hdr|.body / pair-b.hdr|.body
   │  └─ login-concurrency.json        # 原始起止/耗时/重叠/wall clock
   ├─ cors/  cors2/                    # 预检、跨源、Origin=null、evil Origin
   ├─ edge/                            # 查询串、Origin 变体、413/415、Bearer、80 acme/308
   ├─ edge2/                           # identity 头、Host、静态方法、config、/auth/config
   ├─ residual/                        # OPTIONS/TRACE/HEAD、gzip、Range、acme、目录、API 前缀
   ├─ residual2/                       # preview-entry token、auth/enter、query
   └─ scripts/                         # 全部探针脚本（可重跑）
      ├─ probe-matrix.ps1
      ├─ header-matrix.ps1
      ├─ login-probes.ps1              # 注意：5 次 POST 已执行，勿重跑
      ├─ login-concurrency-probe.mjs   # 3 次真实无效凭据 + 并发计时；已执行，勿随意重跑
      ├─ residual-probes.ps1
      ├─ edge-probes.ps1
      ├─ edge2-probes.ps1
      ├─ asset-consistency.mjs
      └─ bundle-scan.mjs
```

关键复现命令（Windows PowerShell）：

```powershell
# 1) 版本
curl.exe -sk https://192.144.136.178/_metaontoos/release.json
# 2) 安全头
curl.exe -skI https://192.144.136.178/
# 3) 管理员邮箱泄露
curl.exe -sk https://192.144.136.178/metaontoos-platform/auth/config
# 4) 401 catch-all
curl.exe -sk -D - https://192.144.136.178/api/nonexistent-xyz
# 5) Origin 严格校验（logout）
curl.exe -sk -D - -o NUL -X POST -H "Origin: https://evil.example" -H "Content-Type: application/json" --data "{}" https://192.144.136.178/metaontoos-platform/auth/logout
# 6) TLS 协议/ALPN/OCSP
& "C:\Program Files\Git\usr\bin\openssl.exe" s_client -connect 192.144.136.178:443 -servername 192.144.136.178 -status -alpn http/1.1 < NUL
# 7) 无效凭据 401 + 并发计时（已执行：单发 1 + 并发 2，共 3 次；会再消耗登录配额，勿随意重跑）
node verification/prod-crosscheck-20261127/public/evidence/scripts/login-concurrency-probe.mjs
```

> PowerShell 5.1 陷阱（已记录）：把含双引号的 JSON 作为 `curl -d` 参数会被 CRT 引号解析吞掉，实测服务端收到非法 JSON；复测登录时请写入文件并使用 `--data-binary "@body.json"`。本报告的 r1–r3 即受此影响，不作为凭据尝试计算。

## 7 修复建议（按优先级）

| 优先级 | 动作 | 对应 |
| --- | --- | --- |
| 立即（P2） | `/auth/config` 仅在 `bootstrapAuthorized=true` 时返回邮箱；补匿名断言测试 | PUB-01 |
| 域名上线前 | 加 HSTS；签发含 DNS SAN 证书；启用 HTTP/2；统一安全头 | PUB-02/04/12 |
| 本迭代 | `server_tokens off` + 自定义错误页；静态资源 immutable 缓存 + gzip/br；robots/sitemap/favicon 语义修正 | PUB-03/06/08 |
| 本迭代 | 405 补 Allow；HEAD/OPTIONS 与 GET 对齐；auth 端点按 pathname 匹配、忽略 query；未知路由 404 或带 code | PUB-07/10/11 |
| 加固 | CSP 扩展（Report-Only 起步）；Cookie 改 `__Host-` 前缀；JSON 响应补 XFO/CSP（或统一中间件） | PUB-04/05/09 |
| 运维 | 证书到期告警（2026-12-02）、验证 ACME 自动续期、评估 OCSP stapling | PUB-12 |
| 设计评审 | 登录限流建议增加 IP/设备维度或失败退避，评估“仅按邮箱计数”的可用性风险 | §2.8 观察（未实测 429/DoS） |

## 8 附录 A：登录 8 次 POST 记录

| 序号 | 请求（关键部分） | 状态 | 响应体 | 说明 |
| --- | --- | --- | --- | --- |
| r1 | 同源 Origin + `application/json` + 凭据体 | 400 | `{"message":"账号请求必须是有效JSON对象。"}` | PowerShell 吞引号，实际非法 JSON；非凭据尝试，不计入限流 |
| r2 | 同上（重复） | 400 | 同上 | 同上 |
| r3 | 同上（重复） | 400 | 同上 | 同上 |
| r4 | 无 Origin | 403 | `{"message":"仅允许当前页面的同源操作。"}` | CSRF 校验，未到应用层 |
| r5 | `Origin: https://evil.example` | 403 | `{"code":"UNTRUSTED_ORIGIN",...}` | CSRF 校验，未到应用层 |
| r6 | 真实无效凭据（`single`）：UTF-8 文件 + 同源 Origin/Referer | 401 | `{"message":"请登录后访问工作区。","code":"UNAUTHORIZED"}`（66B） | 基线 41.7ms；无 Set-Cookie/Retry-After/RateLimit |
| r7 | 同上（`pair-a`，与 r8 严格并发） | 401 | 同上 | 35.1ms；与 r8 重叠 34.2ms |
| r8 | 同上（`pair-b`，与 r7 严格并发） | 401 | 同上 | 45.1ms；并发对 wall clock 47.4ms |

配额合计 8/8，未超限；真实凭据尝试 3/5。不存在账号的登录失败 → 401 统一文案**已验证**（未进入密码校验分支）；429 未触发（该邮箱计数=3，代码阈值 >8/60s）；登录失败审计事件未验证（无日志访问权）。r6–r8 原始头/体与计时见 `evidence/auth-invalid/`，脚本为 `evidence/scripts/login-concurrency-probe.mjs`。

## 9 附录 B：环境与时间线

| 项 | 值 |
| --- | --- |
| 客户端 | Windows PowerShell 5.1；curl 8.13.0 Schannel；openssl 3.5.7；node v26.3.0 |
| 目标 | 192.144.136.178:443 / :80；nginx/1.28.3 (Ubuntu) |
| 生产 SHA | 0fbdaf69f455e48c19239d37bf51dcc15db4dbef（release.json 与本地 HEAD 一致） |
| 首页/资源时间戳 | release.json `Last-Modified: Fri, 27 Nov 2026 09:34:57 GMT`；响应 `Date` 10:56–11:33 GMT |
| 证书有效期 | 2026-11-25 21:21:34 → 2026-12-02 13:21:33 GMT |
| 本报告生成 | 2026-11-27 19:38 CST 前后 |

本报告只覆盖匿名/未登录面；认证后授权、数据隔离、审计日志、发布链路与数据库不在本次范围。所有“未验证”项均按未验证记录，未推断为缺陷。
