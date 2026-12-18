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
