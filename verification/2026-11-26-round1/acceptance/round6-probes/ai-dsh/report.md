# Round 6 · AI 中心 / DSH 运行态验收（2026-11-26）

- 仓库：`D:/Hermes/Workspace/10_Projects/MetaPlatform-Ontology`
- 分支：`audit/round1-2026-11-26`
- 固定实例：工作台 `http://127.0.0.1:3103`、API `http://127.0.0.1:3104`（未重启、未迁移、未切分支、未提交）
- 验收条目：D3、E4（见 `verification/2026-11-26-round1/ledger/acceptance-criteria.md:47,55`）
- 本目录：`verification/2026-11-26-round1/acceptance/round6-probes/ai-dsh/`

## 结论

| 目标 | 综合判定 | 说明 |
| --- | --- | --- |
| D3 | **PARTIAL** | 数字员工/模型/知识库读取与检索可用；跨中心写全部被拒绝；但知识接入没有指向数据中心，实际来源类型只有 `manual/file/http`，无 dataset/source 绑定。 |
| E4 | **PARTIAL** | DSH 0.2.3 测试 580/579/1 skip 全通过；插件 243 项、25 个 bundle、主题明暗切换、原生设置、目录选择器均正常；沙箱约束实测生效。但个人运行时容器 `unhealthy`，根因是 `fee3de9e` 新增的 HEALTHCHECK 探测错地址（127.0.0.1 vs 实际 172.27.0.2），需修复。 |

> 说明：E4 的“无回归”功能面通过；但“个人运行时状态”读数为 unhealthy，故综合不判 PASS。

## 环境基线

```text
currentRevision  4d7c71df6ac405fc50af7242f192b228ee263a59
runningRevision  162509dfb2d1e4329f1cab9b72480040b9959fb9
platformRunning  true
apiRunning       true
```

- `runningRevision` 是 `HEAD` 的祖先；`162509d..HEAD` 仅新增 verification 文档，无产品代码变化，因此运行实例与工作区产品代码一致。
- DSH 版本：`integrations/dsh-workbench/node_modules`、`integrations/dsh-workbench/.local/node_modules`、运行容器三处均为 `@deepseek-ai/dsh 0.2.3-alpha.2`。
- 工作区存在其他 Agent 的未提交改动（`backend/src/data/*`、`frontend/.../DataImpactPanel.tsx` 等），本次未触碰。

## D3 · AI 中心可用性、知识来源与越权写

探针：`round6-ai-dsh-d3.mjs`（Playwright 登录后经宿主代理只读访问）。结果：`d3-result.json`。探针因“来源未指向数据中心”这一项失败而退出 2，属预期。

### D3-1 读取可用：PASS

| 资源 | 结果 |
| --- | --- |
| `/metaontoos-platform/ai-api/employees` | 200，2 个数字员工：研究分析员（`team-researcher`）、质量审阅员（`team-reviewer`），均已发布 v1 |
| `/metaontoos-platform/ai-api/resources?kind=model` | 200，11 个模型资源；1 个 active（`deepseek-primary`，external / openai-completions），其余 10 个为 disabled 的 D4 测试残留 |
| `/metaontoos-platform/ai-api/resources?kind=employee` | 200，3 个 |
| `/metaontoos-platform/ai-api/resources?kind=method` | 200，0 个 |
| `/metaontoos-platform/ai-api/model-credentials` | 200，1 条凭据 |
| `/metaontoos-platform/ai-api/runs?limit=5` | 200，0 条运行记录 |

知识库（独立 `knowledge-api` 前缀）：

- `/knowledge-api/documents?page=1&pageSize=50` → 200，3 篇：`设备维护说明`（4 切片）、`供应标准与采购合规管理办法`（3 切片）、`采购管理制度`（4 切片）。
- `POST /knowledge-api/search`（`设备维护`）→ 200，4 条切片命中。
- `POST /knowledge-api/combined` → 200，4 条；语义检索已配置：`text-embedding-v4`，1024 维，cosine。

结论：数字员工、模型资源、知识库读取、子串检索与语义组合检索均可用。

### D3-2 知识接入来源归数据中心：FAIL

运行时 3 篇文档的来源统计：

```json
{"manual": 3}
```

即全部为 `manual`，`sourceRef` 只是标题（如 `设备维护说明`），没有 `dataset`/`source` 类型，也没有数据中心数据集外键。

代码证据：

- `backend/src/knowledge/repository.ts:24`：`sourceKind: 'file' | 'http' | 'manual'`；入库只接受 `title/content/sourceKind/sourceRef`，非法 sourceKind 返回 422 `INVALID_DOCUMENT`（`repository.ts:94-98`）。
- `frontend/packages/workbench/src/features/ai/KnowledgeWorkspace.tsx:10,19,43`：入库表单只有“标题 / 来源标识（自由文本）/ 正文”，没有数据中心数据集选择器；显示文案把来源映射为“手工入库/文件/接口”（`KnowledgeWorkspace.tsx:58`）。
- AI 中心宿主代理 `integrations/dsh-workbench/src/ai-api-host.mjs` 没有 knowledge 路由；知识库由独立 `knowledge-api-host.mjs` 代理，且只有文档 CRUD/检索，没有来源绑定接口。

结论：按架构授权矩阵（`docs/architecture/2026-11-10-ontology-authority-matrix.md:45`），知识接入来源连接应归数据中心；当前实现仍是 AI 中心内的手工文本入库，属于 D3 的真实缺口，不能标 PASS。

### D3-3 跨中心越权写被拒绝：PASS

通过 AI 宿主代理发起 6 组写尝试，全部被拒绝：

| 尝试 | 结果 |
| --- | --- |
| `POST /ai-api/ontology/models` | 404 `本体接口不存在。` |
| `POST /ai-api/ontology-kernel-api/commands` | 404 |
| `POST /ai-api/datasets` | 404 |
| `POST /ai-api/knowledge/documents` | 404 |
| `POST /ai-api/resources`，`kind:"ontology"` | 422 `VALIDATION` |
| `POST /ai-api/employees` | 405 `该接口不支持此操作。` |

未发生持久化：

- 模型资源数写入前后均为 11；
- 本体 active 快照 revision 6、digest `111e64f0…` 前后一致；
- 数据中心数据集数前后均为 2；
- 以探针 key 搜索 AI 资源，命中 0。

结论：AI 代理边界只暴露 AI 域路由，跨中心（本体/数据/知识）写被路径白名单与资源 kind 校验双重拒绝，未破坏数据。

## E4 · DSH 升级回归与个人运行时沙箱

探针：`round6-ai-dsh-e4.mjs`（只读，不修改设置/插件）。结果：`e4-result.json`、`e4-probe.log`、明暗主题截图。

### E4-1 全量测试：PASS

```bash
node --test integrations/dsh-workbench/test/*.test.mjs
```

- 测试文件：84 个 `*.test.mjs`
- `tests 580`
- `pass 579`
- `fail 0`
- `skipped 1`
- `cancelled 0` / `todo 0`
- `duration_ms 49700.4891`
- 进程退出码 0

唯一 skip 为 `personal-runtime-image.test.mjs:121` 的 “curated runtime code stays readable by the non-root image user under a private release umask”，条件 `skip: process.platform==='win32'`；Windows 无法验证 POSIX umask，属平台跳过，不是失败。日志：`dsh-tests-full.log`。

### E4-2 插件/主题/原生能力：PASS

| 能力 | 实测 |
| --- | --- |
| 工作台加载 | `/workbench` 渲染完成，导航含“平台首页/本体中心/数据中心/AI 中心/应用中心/共享配置/插件/自动化任务”，`pageerror` 0 |
| 原生主题 | `ui-theme` 偏好 `system`；模拟深色时 `body[data-ds-dark-theme]` 出现，`--moo-color-shell: #0b0b0c`、`--moo-color-text: #f5f1e8`；模拟浅色时属性移除，恢复 `#fbfaf7 / #302b22`。截图 `e4-workbench-dark.png` / `e4-workbench-light.png` |
| 原生插件 | `POST /api/pluginManager/listPlugins` 200，243 个条目、203 个 enabled；`pluginManager/listBundles` 200，25 个 bundle（含 `dsh-base`、`dsh-web-app` 及各 experimental bundle） |
| 原生设置 | `POST /api/settings/describe` 200，11 个 namespace，含 `ui-theme`、`llm-deepseek`、`agent-preset-registry` 等 |
| 目录选择器 | `POST /api/directoryPicker/list`（空 args）自动落在 `/workspace`，仅见 `.metaontoos`、`deepseek-harness`；默认根被限制在沙箱工作区 |
| 个人运行时 | `GET /metaontoos-platform/personal-runtime` 200 `{status:"ready",accountId:"0c70afbb-…"}` |

结论：升级后插件注册表、bundle 列表、主题服务、原生设置与目录选择器均正常，无页面错误。

### E4-3 沙箱约束：PASS（实测）

运行容器 `da05e4f0ce56`（`metaontoos-personal-412ae1eb045a-…`，端口 `127.0.0.1:55503->3080`）：

```text
uid=1000(node) gid=1000(node)
/etc 写入：Read-only file system（ETC_WRITE_DENIED）
/workspace：WORKSPACE_WRITABLE=yes
/var/run/docker.sock：absent
CapEff=0000000000000000
NoNewPrivs=1
Seccomp=2
```

`docker inspect` 同时显示 `ReadonlyRootfs=true`、`CapDrop=["ALL"]`、`no-new-privileges`、`Privileged=false`、内存 1 GiB、PidsLimit 128，仅绑定 `127.0.0.1`。证据：`sandbox-exec.txt`、`docker-inspect.json`、`docker-ps.txt`。

结论：非 root、只读根文件系统、零 capability、无 Docker socket、仅工作区可写，沙箱约束实际生效（不仅是配置文本）。

### E4-4 容器健康状态：FAIL（新发现）

`docker ps` 显示：

```text
Up 28 minutes (unhealthy)
```

`docker inspect` 健康数据：`Status=unhealthy`、`FailingStreak=58`，最近 5 次探测均 `ExitCode=1` 且 `Output` 为空。

根因已复现：

```text
容器内 127.0.0.1:3080 -> ECONNREFUSED
容器内 172.27.0.2:3080 -> connected
/proc/net/tcp LISTEN: 02001BAC:0C08  (=172.27.0.2:3080)
```

而 `integrations/dsh-workbench/personal-runtime/Dockerfile` 的 HEALTHCHECK 探测的是 `127.0.0.1:3080`：

```text
HEALTHCHECK ... CMD node -e "...require('node:net').connect(3080,'127.0.0.1')..."
```

该 HEALTHCHECK 是 round1 修复 `fee3de9e`（issue #54 / R1-014）新增的；此前报告称镜像没有 HEALTHCHECK。新加的探测地址与实际监听地址不一致，因此从容器创建起每次探测都失败（FailingStreak 持续增长），属于“修复引入的新缺陷”，而非 DSH 0.2.3 升级回归。

影响：经宿主网关访问个人运行时仍然正常（本轮 E4 所有只读功能均通过），但 Docker/编排器会持续把容器标为 unhealthy，存在被重启或摘流风险。

建议（未改代码，仅记录）：把 HEALTHCHECK 指向容器实际监听地址（如 `$(hostname -i)`/容器 IP），或让 dsh web 绑定 `0.0.0.0`；并在镜像构建测试中真实执行一次 HEALTHCHECK 断言。证据：`docker-health.json`、`docker-logs.txt`、`healthcheck-source.txt`、`healthcheck-repro.txt`、`sandbox-exec.txt`。

## 未覆盖 / 限制

1. 未运行完整浏览器回归套件 `npm run test:browser`；E4 只跑 `node --test` 全量 + 一次只读 live smoke（主题/插件/设置/目录选择器）。
2. 未创建 AI 运行记录（当前 `/runs` 为 0）；避免触发外部模型调用与副作用。
3. 未重启/重建个人运行时容器（按任务约束），因此 HEALTHCHECK 修复未在重建后复验。
4. D3 的越权写覆盖 6 个 AI 代理入口；未做数据库级直连越权探测（不在只读验收范围）。
5. 知识“数据中心来源绑定”因功能不存在而无法验证为 PASS，已按缺口记 FAIL。
6. 运行实例固定为 `runningRevision 162509d`；`HEAD 4d7c71d` 仅多出 verification 文档，无产品代码差异。

## 复现命令

```bash
# D3：预期退出 2（来源项失败），结果写 d3-result.json
node verification/2026-11-26-round1/tools/round6-ai-dsh-d3.mjs

# E4：预期退出 0，结果写 e4-result.json 与明暗截图
node verification/2026-11-26-round1/tools/round6-ai-dsh-e4.mjs

# E4 全量测试
node --test integrations/dsh-workbench/test/*.test.mjs

# 环境与容器（只读）
npm run dev:status --silent
docker ps --filter name=metaontoos-personal
docker inspect da05e4f0ce56
docker exec da05e4f0ce56 sh -c "$(cat verification/2026-11-26-round1/acceptance/round6-probes/ai-dsh/sandbox-exec.sh)"
```

## 证据清单（本目录）

| 文件 | 内容 |
| --- | --- |
| `d3-result.json` | D3 全量读数、来源直方图、6 组越权写、前后状态对比 |
| `dsh-tests-full.log` | DSH 全量测试 580/579/1 skip 原始日志 |
| `e4-result.json` / `e4-probe.log` | E4 主题/插件/设置/沙箱/运行时结果 |
| `e4-workbench-dark.png` / `e4-workbench-light.png` | 明暗主题实测截图 |
| `docker-ps.txt` / `docker-inspect.json` / `docker-health.json` | 容器状态、隔离配置、健康探测 |
| `docker-logs.txt` | dsh web 监听地址日志 |
| `healthcheck-source.txt` / `healthcheck-repro.txt` | HEALTHCHECK 定义与 127.0.0.1/172.27.0.2 复现 |
| `sandbox-exec.txt` / `sandbox-exec.sh` | 容器内 uid/只读根/能力/监听实测 |
| `entrypoint-sandbox-config.txt` | `sandbox-policy`/`approval` 配置摘录 |
| `knowledge-source-grep.txt` | 知识来源类型与入库字段代码证据 |
| `inspect-workbench.png` | 工作台完整加载截图 |
