# 2026-12-17 自托管 Runner 整合与腾讯云生产发布记录

## 结论与边界

- 仓库 `Bert0000000000/MetaOntoOS` 的原 `main`（`ce0ef4cc`）先与本地上一个目标已完成的 56 个提交 `2554810a` 整合，再合并自托管 Runner 分支；最终生产运行版本为 `75e971960309dc880a9e97987903cc12f9806e20`，前一个生产版本为 `c1c616daa6bed0f5789752717c08515b4c32672f`。
- 本次发布走 `tencent-manual-deploy.yml` → `infra/tencent/ci_client.py` → 原 `environment: tencent` → `metaontoos-ci` 受限 SSH 强制命令 → 原 `release.sh` 控制器。它不是普通 push 自动发布：自动 `workflow_run` 因 `TENCENT_DEPLOY_ENABLED=false` 跳过。凭据只来自受保护 environment；没有复制生产私钥进普通 CI 或 Runner 镜像。
- 发布回执 `release_status=success`、`exit_code=0`、`active_revision=requested_revision=75e97196…`。发布后独立只读验证 4/4 通过，公开版本与部署版本一致。
- 本记录只覆盖腾讯云单实例上已验证的版本、读接口和发布安全门禁；不把本地回归或本次只读核验写成完整业务验收。后续 push 的普通 CI 结果以 GitHub Actions 页面与实际日志为准。

## 发布前：不兼容类型键迁移的安全门禁

本地上一个目标发现 Neo4j 旧键把类型直接编码进节点键，跨类型迁移/删除可能撞键；新代码改用带类型身份的键。生产旧版本 `c1c616da` 没有此逻辑，只升级应用二进制而不迁移已有图数据会使新读路径看不到旧数据，普通回滚二进制又不能恢复被新写入的数据。

`c9abf6a4` 将 `backend/scripts/migrate-ontology-type-keys.ts` 接入 `infra/tencent/release.sh`：发布前先审计并确认待迁移数量；在受控停写窗口先停旧 API，再使用独占备份执行 `--apply`；迁移、服务切换/复核任一失败时逆迁移键并恢复旧 API。rollback 同样禁止仅重启旧二进制而跳过键恢复。CI 增加类型键发布路径的定向脚本测试，`infra/tencent/tests/test_type_key_release.py` ↗ 覆盖迁移、回滚与失败路径。生产结果由本次成功回执和升级后只读数据核验交叉确认；没有在本地伪称已检查服务器内部日志。

## 关键提交

| 提交 | 作用 |
| --- | --- |
| `88a47d8a` | 合并自托管 Runner 分支到当前 `main`，保留当前测试修复与工作流迁移 |
| `50defbac` | 三处数据测试对齐当前 typed 本体契约 |
| `19eb3e21` | 修正 `recognition-new-type-adoption.test.mjs` 中的命令路径，质量门禁全绿 |
| `c9abf6a4` | CI 与发布脚本接入类型键审计/迁移/回滚门禁 |
| `9793a3d1` | 自托管 checkout 前丢弃工作流内旧 `.git`，避免 fetch 被 sparse clone 配置拖慢 |
| `ff105db1` / `ff4204e7` / `e5d411be` / `75e97196` | 精确源码归档经 GitHub API 传给 Runner，分片并发下载并校验 SHA 与 bundle 摘要 |

## 发布通道与耗时

自托管 Runner 上 git 全量拉取和按范围请求归档的耗时不稳：早期 8 段方案在 30 分钟内仅完成部分分段并被取消，因此 `75e97196` 把范围下载提升到 64 段并发。`ff4204e7` 及后续提交只改变安全传输实现，不改变发布权限边界。

- Runner：`metaontoos-tencent-1`；标签 `metaontoos-ci` 等；发布 job 在 `tencent` environment 中运行。
- 发布 run：`50084563074`，`workflow_dispatch`，`requested SHA=75e97196…`。
- 发布时间（UTC）：下载与校验后，控制器 `15:12:22Z` 开始、`15:16:29Z` 返回成功；公开版本检查随后通过。
- 临时 Release 资产：`ops-source-75e97196`（仅私有仓库内、精确 SHA 源码归档），发布后与其它临时传输资产一并删除。临时 Release 不是生产回滚备份；服务器保留的原发布目录和受控回滚才是。

## 证据

证据目录 `verification/tencent-release-20261217/`（本地交付证据；不包含私钥或令牌）：

- `release-75e97196-artifact/tencent-release-result.json`：从 Actions artifact 解压得到的控制器回执；`previous_revision=c1c616da…`、`active_revision=75e97196…`、`job_id=0a5019c65fde419b986a073561205e16`。
- `pre-deploy-readonly-c1c616da.json`：升级前只读基线，4 项全过；22 个模型记录中 9 个活跃、9 个活跃类型可读。
- `post-deploy-readonly-75e97196.json`：升级后同一只读脚本 4 项全过；公开 revision 精确匹配；22 个模型记录、9 个活跃类型可读，未出现活跃不变量或可读性回退。两次的集合大小相同不等于逐个实例已比对，脚本只验证既定不变量和只读样本。
- `release-50084563074-logs/`：Actions 日志中的公开版本验证与控制器回执输出（GitHub 已将密钥脱敏，不入库）。

## 发布后的 CI 复验

- 生产发布完成不等于仓库 CI 全绿。对已部署提交 `75e971960309dc880a9e97987903cc12f9806e20` 重跑 `ci.yml`（run `50084394907`，attempt 2，自托管 `metaontoos-tencent-1`）：`Workflow validation`、`Browser (prototype-ontology)`、`Browser (prototype-ai)` 已通过；`Browser (website and official dsh)` 于 15:47:35Z 失败，随后 Source tests and builds 继续执行，其余矩阵与聚合门禁仍待完成。
- platform 浏览器套件的 `summary.json`（Actions artifact `browser-platform`，本地核对副本在证据目录）记录 20 个脚本中 11 个退出 0、9 个退出 1：`entry-routing`、`website-browser`、`test-platform-browser`、`test-ontology-persistence-browser`、`test-floating-input-browser`、`test-orbit-home-browser`、`test-orbit-effects-browser`、`test-ontology-modeling-browser`、`test-shared-service-browser`。失败包括官网 iframe 标题等待超时、官方工作台入口 `/open-in-app/apps` 403、输入编辑器/建模接口/人员标题超时，以及总览粒子命中被标签截走；不能据此宣称平台浏览器门禁通过。
- 其中总览命中缺陷有独立复现和修复：`docs/prototypes/orbit/orbit.css` 让收起态粒子标签不再接收指针命中（展开态标签保持可点），提交 `cd64b00f fix(orbit): keep overview labels from intercepting particle clicks`，并登记到 `docs/quality/recurrence-register.md` 的 `UI-ORBIT-DENSE-01`。本地用锁定 Playwright + Chrome 先复现 `employee` 被相邻 `partner` 标签截获，再得到完整 effects 套件 19/19 通过、质量门禁 29/29；这是本地非 CI 证据，尚未改变生产运行的 `75e97196`，也未使其余 8 个 platform 脚本或整套 CI 转绿。

## 仍保留的限制

- `TENCENT_DEPLOY_ENABLED=false` 让普通 push 只跑 CI，不自动发布；应急手动发布需要显式 dispatch 到受保护 environment。是否开启自动发布是运营策略，不应把本次发布成功写成已开启持续部署。
- 自托管 Runner 位于生产宿主特权容器内，属于私有仓库设施，不能开放给不可信 PR；具体隔离与资源边界见 `docs/operations/2026-12-17-self-hosted-ci-runner.md` ↗。
- 本次转移采用大归档并发下载，耗时仍受 Runner 到 GitHub 的网络影响。后续若改用其它源码入站缓存，仍须受发布租约、过期清理与精确 SHA/摘要校验约束。
- 生产当前运行 `75e97196`，而活动分支后续包含该提交之外的发布记录和总览交互修复；只有后续提交再次通过完整 CI 并按受控流程部署后，才能升级“当前生产版本”的描述。

## 2026-12-18：自托管 Runner 原生验收的 cgroup 适配

- `02de5287` 的 CI run `50188830090` 中 `Source tests and builds`、六个原型/官网浏览器 job 与质量门禁均通过；`Browser (website and official dsh)` 在个人运行时验收首先启动原生容器处失败。归档的 `report.json`（`verification/tencent-release-20261217/ci-50188830090/`）显示 Docker `run` 返回 125，native 容器异常退出 128 且停在 `created`，最后已清理容器、网络、卷与测试库。结合 `infra/ci-runner/README.md` 的内层 `cgroupfs` 限制，定位为验收此前固定传入的单容器 cgroup 限额在嵌套 Runner 不受支持；该失败版本没有上传或发布。
- 代码修复保持严格默认：`createPersonalRuntimePool` 的 `resourceLimits` 默认 `per-runtime`，安全隔离参数不变；新增显式 `parent-aggregate` 策略只供外层已有聚合上限的 CI 验收使用，并由验收脚本在 `CI=true` 且工作流显式设置环境变量时选择，非 CI 强制保持默认。未知策略在任何 Docker 操作前拒绝。回归测试同时验证默认四个限额仍在、聚合策略仅移除四个 cgroup 限额且其余隔离参数完整、未知策略 fail-closed。
- 该阶段的验证是本地单元/服务回归与静态核对；嵌套 Runner 的真实通过结果须以修复提交的新 CI run 与其 personal-runtime `report.json` 的 `resourceLimits` 为准，不把本地回归写成生产已发布。

## 2026-12-18：Runner 原生验收进入真实工作台后的就绪屏障

- `2955f6e6` 的 CI run `50195977439` 中 `Source tests and builds`、六个原型/官网浏览器 job、`Browser (prototype-ontology)`、`Merge quality gate` 与 `Workflow validation` 通过。`Browser (website and official dsh)` 第 11 步镜像构建成功，第 12 步首先启动的原生容器也已 `running`，`report.json` 记录 `resourceLimits="parent-aggregate"`、容器最终 `exitCode=0` 且清理完成：内层 cgroup 限额适配已生效，不能把本次失败归回启动失败。
- 本轮真实失败点为个人运行时验收的首页登录就绪检查：`loginOwner` 等待官方工作台会话节点出现后再调用 `networkidle`，30 秒超时；归档报告（`verification/tencent-release-20261217/ci-50195977439/`）的页面抓取显示 A 用户已经进入完整的 `/workbench`，而 B 用户尚未登录。另有两条 `POST /api/remoteConnection/loginUrl` 的 403 被旧逻辑全部记作未预期拒绝；该请求是官方壳层的静态探测，按已有策略不应转发，不能读取能力或业务数据。
- 修复未放宽安全断言：`loginOwner` 改用显式工作台就绪屏障（会话节点 + `document.readyState === 'complete'`），不再要求官方 SPA 达到 `networkidle`。只有精确的 `POST /api/remoteConnection/loginUrl` 且状态 403 才进入单独的 `knownOfficialShellDenied` 证据；其他拒绝仍按既有 `expectedDenied` / 生命周期分类并保留 `unexpectedDenied` 为空断言。新增 `integrations/dsh-workbench/test/personal-runtime-browser-evidence.test.mjs` 回归覆盖分类边界、就绪调用顺序及不调用 `networkidle`。
- 本地验证：新增浏览器证据回归 3/3 通过（exit 0），`npm run typecheck --prefix backend` 通过（exit 0），`git diff --check` 通过（exit 0）。这些是修复提交前的本地验证；真实结果仍以推送后的新 CI run 与其 `report.json` 是否到达后续凭据/原生模型验收为准，不写成 CI 已全绿或生产已更新。

## 2026-12-18：自托管 Runner 验收的数字员工绑定与隔离图

- `2f4ea55a` 后的 run `50211667560` 进入数字员工阶段并在目录读取返回 403；`4cc61f5e` 修复验收入口：员工角色按真实产品权限边界同时授予 AI、ontology、data 三类资源，验收 fixture 通过公共内核命令幂等发布规范类型，并在页面保存前选择精确 `本体版本`、校验草稿/发布/只读回读的绑定一致。没有放宽后端鉴权，也没有用内存或 mock 替换公共内核。相关 fixture 回归与宿主类型检查本地通过。
- run `50218221937`（head `debdd262`）中 `Source tests and builds`、其余原型/官网浏览器 job、`Workflow validation`、`Merge quality gate` 通过；`Browser (website and official dsh)` 的真实浏览器已通过 A/B 登录、官方模型设置 UI 的凭据写入、作者/读者权限与员工目录绑定，不再停在 503 `SEMANTIC_UNCONFIGURED`。
- `debdd262` 在 `.github/workflows/ci.yml` 的 `platform-browser` job 增加仅对该 job 可用的隔离 Neo4j `2026.10.0` 服务，固定镜像 digest、使用一次性凭据和 256/384/128 MB 容器内存上限；`backend/scripts/verify-personal-runtime.ts` 仅在显式 CI 模式把该 loopback 端点传给个人运行时验收，本地默认路径保持不变。`ci-runtime-config.mjs` 与 `ci-runtime-config.test.mjs` 校验“缺参/非 loopback 拒绝”以及工作流服务范围、env、脚本接线；本地回归与质量门禁 29/29 通过。

## 2026-12-18：官方图片附件 `mediaType` 网关拒绝

- run `50218221937` 的归档平台产物中，个人运行时 `report.json` 显示并发真实模型检查失败：B 页面的自动标题请求到达 fixture，但 B 的主请求在 barrier 等待 A；A 页面仍显示 `重试上传 private-a.png` 与操作员尚未发送的草稿，未发出 `/api/session/prompt`。`unexpectedDenied` 精确记录 A 的 `POST /api/session/uploadFileBinary` 返回 400 `PERSONAL_RUNTIME_UNAVAILABLE`，因此 barrier 双方未到齐，fixture 返回 504，根因是图片上传先失败，不应删除附件或放宽模型验收断言。
- 检查已安装的官方 `@deepseek-ai/dsh-client-file-upload` 客户端：普通附件用 `upload` 发送 `{sessionId,name?}`，图片用 `uploadImage` 发送 `{sessionId,mediaType,name?}`，两者同为 `POST /api/session/uploadFileBinary`，content-type 为 `application/octet-stream`；官方服务端按可选 `mediaType` 选择图片处理。`integrations/dsh-workbench/src/personal-runtime-gateway.mjs` 的裸字节路由白名单只允许 `sessionId` 与 `name`，因此错误拒绝了官方图片请求，且现有网关回归只覆盖普通附件。
- `9e3de94d` 只把官方文档化的可选 `mediaType` 加入白名单；其余未知查询参数、非 POST、非 `application/octet-stream` 仍拒绝，字节内容与图片类型继续由原生处理器校验和暂存。新增 `personal-runtime-gateway.test.mjs` 回归先真实失败（预置错误 header 为 415，修正测试请求后为 400），修复后检查 `mediaType=image%2Fpng` 原样转发、8 字节 PNG 负载到达原生服务、带额外 `redirect` 查询仍返回 400 且不触达原生服务。该文件 40/40、相邻 52/52、`npm run typecheck --prefix integrations/dsh-workbench` 与质量门禁 29/29 退出码 0。
- run `50224758595`（head `9e3de94d`）验证了 `mediaType` 修复后的真实链路：个人运行时 `report.json` 记录上传接口已返回 200，且 A 页面出现了带 44 字节 PNG 的 `private-a.png` 附件；但并发模型阶段仍超时，没有宣称该 run 通过。归档产物在 `verification/tencent-release-20261217/ci-50224758595/`。
- 本轮归档的 `failure-0.png` 与 `progress.json` 把剩余失败定位在验收驱动与官方附件 UI 的就绪竞争：A 页面的草稿文本仍在输入框内、附件尚在浏览器本地预览，服务端未收到 `/api/session/prompt`，B 页面也没有请求到达模型 fixture。网关传回成功回执不等于浏览器已把附件挂到可发送的会话草稿；之前的驱动只要看到移除按钮就按 Enter，可能落在附件组件仍 `aria-busy="true"` 的时间窗。

## 2026-12-18：等待官方附件上传完成后再发送图片消息

- 检查本机官方客户端源码：`ComposerAttachments.tsx` 在附件上传期间渲染带 `aria-busy="true"` 的同名预览按钮；上传响应成功且收据被官方解析器接受后，按钮才退出忙碌态。`uploadImage` 返回 `{ok:true,value:{receiptId,image,...}}`，不是仅以 HTTP 200 判定成功。
- `nativeChat` 的附件分支先注册 `/api/session/uploadFileBinary` POST 的响应等待，再输入文件；收到响应后校验 HTTP 200 与 JSON `ok:true`，等待官方预览按钮可见且其 `[aria-busy="true"]` 状态脱离，之后才按 Enter 并等待 `/api/session/prompt`。这一修改只加强验收驱动，不修改产品上传、草稿或模型服务逻辑，也不删除任何“模型必须真实收到请求”的断言。
- 新增 `personal-runtime-browser-evidence.test.mjs` 回归 `native image chat waits for the official upload-ready state before pressing Enter`：假页面在预览刚出现时仍处于忙碌态，若驱动抢先按 Enter，假 composer 会忽略发送并让等待请求超时；修复后的驱动在响应与官方就绪屏障都完成后发送一次。该文件 4/4、host `typecheck` exit 0、`npm run typecheck --prefix integrations/dsh-workbench` exit 0。`npm test --prefix integrations/dsh-workbench` 的本地全量结果为 669 通过、3 失败、1 跳过：两个构建可复现性测试因 Windows 临时目录 esbuild 产物 `Access is denied` 失败，一个语义验收超时失败；均未修改断言、未记为通过。CI 真实浏览器与生产仍待新提交的 run 确认。

## 2026-12-18：图片回读验收使用官方 `session/attachment` 线协议

- run `50248139448`（head `8f707382`）的真实浏览器已越过图片上传与发送，原生模型 fixture 收到请求并发出回复，随后停在附件持久化回读断言。失败并非网关拒绝图片上传或跨用户数据泄漏，而是验收脚本调用 `session/attachment` 时把 `attachmentId` 平铺在 `request` 根上；官方 typert 边界按 `additionalProperties:false` 拒绝，返回 `gateway/input-invalid`（`wire field "request" failed boundary validation`）。
- 官方 `session/attachment` 的请求结构是 `{request:{sessionId,attachment:{attachmentId,mediaType,bytes,width,height,name?,originalDimensions?}}}`，该 RPC 是已持久化图片的回读，不是上传接口。修复仅在 `integrations/dsh-workbench/verification/personal-runtime/assertions.mjs` 新增 `imageAttachmentReadRequest` 构造并校验官方嵌套形状；`backend/scripts/verify-personal-runtime.ts` 的三处回读（A 自读两次、B 访问 A 会话、B 在本会话引用 A 的附件）都改用同一 helper，仍保留原始字节、像素、名称及跨用户拒绝与不泄漏断言，不改生产网关、权限或附件实现。
- 新增 `integrations/dsh-workbench/test/personal-runtime-attachment-wire.test.mjs`：锁定嵌套 `request.attachment`、拒绝平铺根字段、只转发官方允许字段、不修改输入、缺失/非法参数报错。与相邻浏览器证据回归共 5/5 通过；`npm run typecheck --prefix backend`、`npm run typecheck --prefix integrations/dsh-workbench` 与 `git diff --check` 退出码均为 0。真实 `report.json` 完整通过及生产发布仍待推送后的新 CI run，不写成已验证。

## 2026-12-18：官方会话状态确认标记 `sessionStatus/mark`

- run `50271893719`（head `b9e64077`）的归档 `report.json` 已走到个人运行时验收最后一项；`unexpectedDenied` 精确列出 8 个 `POST /api/sessionStatus/mark` 403，官方客户端报 `Reading acknowledgement could not be confirmed`。这是官方工作台真实调用的 owner 读取确认路径，不是测试页面噪声，不能加入拒绝豁免。
- 已安装官方协议中该 unary Remote 入参仅允许 `{sessionId, action}`：`action` 为 `{type:'unread'}` 或 `{type:'read'|'acknowledge', throughTurn: 非负安全整数}`。它只更新 owner 自己的已读/提醒记录，不写模型历史，也不是管理能力。
- 修复在 `integrations/dsh-workbench/src/personal-runtime-policy.mjs` 的 `permitNativeRpc` 内为该 endpoint 单独做窄形状校验，仍经原有账号 cookie/runtime 选择与跨账号 409 边界。没有改验收拒绝分类、模型历史、权限规则或其他原生命令。
- 新增 `personal-runtime-policy.test.mjs` 与 `personal-runtime-gateway.test.mjs` 两项独立回归，覆盖三种合法动作、额外字段、错误类型/`throughTurn`、原型键、自有实例传输与跨账号拒绝。两项测试文件合计 52/52（exit 0），宿主 typecheck exit 0；`npm test --prefix integrations/dsh-workbench` 为 673 通过、3 个既有本机基线失败（两个构建字节复现 Access denied、一个语义 envelope 测试连接重置）、1 跳过。在无竞争负载下重跑本地原生验收，仍停在第一个工作台就绪等待（早于本修复的 mark 阶段），故不把该次本地运行记为通过；等待推送后的新 CI run 的 `report.json` 与生产发布验证。

## 2026-12-18：数字员工验收改用真实账号并覆盖移动端绑定布局

- run `50282299525`（head `7affd2a4`）已通过第 12 步个人原生运行时完整验收（`Verify personal native runtime through PostgreSQL, Docker and official UI`），其余源码、原型浏览器、官网浏览器及质量门禁此前均已通过；该 run 仅在第 13 步数字员工验收失败，因此仍不计整套 CI 绿。
- 根因是历史员工验收走 `进入本地预览`，未经过真实账号身份层，也没有已发布本体供“本体版本”选择器渲染；在补上真实账号和已发布本体 seed 后，390px 详情页横向溢出：`scrollWidth=509 > clientWidth=364`。真实账号的完整页面流程还会暴露权限撤销等预览不能证明的产品路径，故不能把无认证预览通过继续当作员工验收路径。
- `scripts/ai-acceptance.mjs --employees` 现启动自有 loopback Supabase 兼容身份夹具（`scripts/ai-identity-fixture.mjs`），经真实 `/api/auth/initialize` 初始化并登录；它通过公共内核命令幂等 seed、发布并绑定 active 本体（`seedEmployeeCatalogOntology`），再把账号凭据仅注入该次验收的浏览器进程，日志/报告对凭据做脱敏。`test-ai-employee-browser.mjs` 强制断言已建立真实 `/login` 会话、模型表单选择精确 `本体版本` 且只读回读一致，不允许回退到预览模式。
- 布局修复仅在员工页作用域约束字段、`select` 和原生选择框宽度并单行省略（`frontend/packages/workbench/src/features/ai/employees/employee.css`）；版本选择器保留完整 option 值。浏览器验收在 390px 深浅主题中输出溢出元素诊断并断言员工详情与 `ai-frontend` 均无横向溢出。
- 新增 `scripts/tests/ai-identity-fixture.test.mjs`，覆盖夹具账号创建/错误 key 拒绝、单次刷新令牌轮换、注销失效及员工验收必须保留真实账号和已发布本体的静态契约。与 `employee-catalog-fixture.test.mjs` 共 4/4 通过，退出码 0。
- 本地实跑 `node scripts/ai-acceptance.mjs --employees` 为 16/16 检查通过、`errors=[]`、`modelRequests=[]`、`authMode=account`、`servedClientMatches=true`；仅使用本地隔离验收服务和自有 loopback 身份夹具，无外部身份/模型调用，不宣称员工已实际执行任务。更新后的截图与报告位于 `integrations/dsh-workbench/verification/ai-service/employees/`。
- 本地对员工账号验收前的失败有真实诊断证据（`scrollWidth=509/clientWidth=364`，首个撑宽元素为 `SELECT` 本体版本）并修复后通过；新的 main 推送、整套 CI 与腾讯云生产发布仍待完成，未把本次本地通过写成生产通过。


## 2026-12-18：新版生产发布遭遇共享磁盘耗尽与手工通道清理缺口

- `87ae7cb5` 对应的完整 CI run `50299578494` 已达到全绿；随后发布进入生产控制器，`87ae7cb5` 本身已包含真实账号员工验收、原生图片上传/发送修复及 CI 可复现性修复，本次未改变任何业务验收门槛。
- 手工发布 `50314582915` 在 Fetch 阶段以 curl 28/92 失败；重试 `50318816277` 下载成功、29 项信任边界测试通过，但控制器安装失败并回滚到 `75e97196`：日志为 `npm ci --prefix integrations/dsh-workbench` 的 `TAR_ENTRY_ERROR ENOSPC`，发布回执 `release_failed_or_revision_mismatch`。公开版本仍为 `75e97196`，未把带 diagnostic 的失败回执当作成功。
- 宿主根盘当时仅余 111 MB；Runner 内层 `/data` 占 7.0 GiB（其中停止服务残留的匿名卷、悬空镜像与构建缓存可回收），且宿主稀疏 `data.img` 未归还已释放块。确认维护 run 已取消、Runner `busy=false` 后，仅清理 Runner 私有 daemon 的停止容器/未用卷/未用镜像/构建缓存并 `fstrim /data`，释放约 11.5 GiB；再清理可重建 npm 缓存。未停止或删除宿主生产容器、数据库卷、当前/previous 发布。宿主空闲空间恢复到 9.6 GiB，生产仍由旧版服务。
- 再次调度 `50322435785` 时，控制器对同一 SHA 返回既有失败回执（按设计去重，不会因外部磁盘恢复而重新开始）。因此需要新提交触发新的受控发布；修复为手工工作流在解包后、控制器安装前运行既有 `reclaim-runner-disk.sh`，并新增静态防回退测试。后续发布结果另记，当前仍待新提交的完整 CI 与生产成功回执。
