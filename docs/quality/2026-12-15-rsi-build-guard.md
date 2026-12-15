# 2026-12-15 · RSI 构建门禁与防复发改进实验（build-guard）

> 用户要求：在这个项目里用 RSI 做一轮改进实验，让项目构建持续提升、以后的同类错误不再发生。
> 本文是本地一轮完整 RSI 闭环（证据 → 计划 → 对照 probe → 机器评分 → 对比 → 提案 → 审核 → 采纳 → 教训）的记录，包含实测与边界。
> 运行产物在 `.rsi/`（被 `.gitignore` 忽略）；可提交的证据快照在 [`rsi-build-guard-2026-12-15/`](rsi-build-guard-2026-12-15/)。

## 1. 结论摘要

- 做了**两轮**原生 RSI 对照实验，均为全新 subagent 探测、统一任务 T、每个 probe 仅写自己的目录：
  1. `r20261215-build-guard`：baseline / gate-first / gate-first-edit × 3 次重复。三个变体全部 **13/13、通过率 1、3/3 重复通过**（总分 39/39）。小型单次修复任务上基座模型已自觉读取 CI 配置、逐条执行并报告退出码，**gate-first 单独没有增量证据，不据此采纳**。
  2. `r20261215-recurrence-guard`（`parent=r20261215-build-guard`，同一任务 T，rubric 增加“新增独立防复发回归测试”2 分与“报告写明回归路径”1 分）：baseline **13/16、通过率 0（0/3 通过）**；recurrence-guard **16/16、通过率 1（3/3 通过）**。唯一差异是候选三次都新增了 `test/regression.test.mjs`；三份测试在原始有缺陷 fixture 上独立复跑均 **exit 1（红）**，修复后 **exit 0（绿）**。
- 按证据经 `rsi-propose → rsi-review approve → rsi-adopt`（workspace 模式、冒烟通过）采纳两份工作区 harness 文件：根 [`AGENTS.md`](../../AGENTS.md) 与技能 [`.agents/skills/build-guard/SKILL.md`](../../.agents/skills/build-guard/SKILL.md)。采纳后本会话宿主立即加载了新的 `AGENTS.md`，技能目录随即出现 `build-guard`。
- 新增 [`scripts/tests/build-guard-guidance.test.mjs`](../../scripts/tests/build-guard-guidance.test.mjs) 作为机械锚点：采纳前红（exit 1，文件缺失），采纳后绿（2/2）；它随 `node --test scripts/tests/*.test.mjs` 进入源测试集合，防止守则/技能被静默删除或抽掉关键约束。
- **边界（不能当成保证）**：这是流程与行为改进，不能保证“错误不再发生”；样本小（n=3），仅本地 Windows + Node v26.14.0 实测，远端 GitHub Actions / Node 24 与生产环境未验证。第 2 轮遭遇 provider `RATE_LIMIT/HTTP 429` 基础设施失败，按协议清空半成品并以全新 subagent 补跑，其中 4 个补跑 probe 使用 `reasoning_effort=high`（其余为默认 max），详见 §5。

## 2. 证据基线

### 2.1 自动失败证据库（`.rsi/evidence/*.jsonl`）

- 483 条、67 个会话，时间 2026-11-23T15:57:55Z 至 2026-12-15T13:35:06Z；来源 tool-error 462、agent-error 21。归一统计见 [`evidence-summary.json`](rsi-build-guard-2026-12-15/evidence-summary.json)。

| 归一类别 | 条数 | 涉及会话 | 说明 |
| --- | ---: | ---: | --- |
| edit old_string 未找到 | 125 | 29 | 凭记忆/过时内容编辑，或读到的范围已过时 |
| grep 路径不存在 | 88 | 37 | 在已移动/拼错的路径上检索 |
| glob 超时 | 40 | 21 | 无过滤宽泛扫描 |
| read 文件不存在 | 13 | 11 | 路径错误 |
| read 二进制/偏移越界 | 12 | 8 | 对错误目标读取 |
| edit 多处匹配 | 9 | 7 | old_string 不够具体 |
| grep 超时 | 7 | 6 | 扫描范围过大 |
| apply_patch hunk 不匹配 | 3 | 1 | 上下文陈旧 |
| CUA/浏览器/MCP 失败 | 87 | 8 | 截图超时、前台/锁屏/快照失效等环境或交互类别 |
| 其他 | 99 | 33 | 参数缺失、模型/上下文/工具用法等 |

其中编辑/检索类（前 8 行）合计 **297/483 ≈ 61.5%**，是当前最大类的可改进 harness 失败模式；CUA 类主要是环境限制，不纳入本轮。

### 2.2 项目构建门禁现状（本地实测，2026-12-15）

| 命令 | 结果 | 边界 |
| --- | --- | --- |
| `node scripts/quality-gate.mjs` | **29/29 PASS**，0 警告 0 失败（合并基线 `ce0ef4cc`） | 在允许 Node 子进程的会话执行；默认 `workspace-write` 沙箱下 `spawnSync git EPERM` 是 DSH 沙箱边界，不是项目门禁失败 |
| `npm run typecheck --prefix backend` | 退出码 0 | — |
| `npm run typecheck --prefix integrations/dsh-workbench` | 退出码 0 | — |
| `npm run build --prefix frontend` | 退出码 0（frontend typecheck 0 error；Vite 产出 190.40 kB JS） | — |
| `node --test scripts/tests/quality-gate.test.mjs` | **20/20 pass** | — |
| `node --test scripts/tests/*.test.mjs` | **91/93 pass、2 fail** | 2 个失败均为 `scripts/tests/ontology-storage-runtime.test.mjs:106/116` 的 Windows ACL 用例：当前管理员令牌下新建目录 owner 为 `BUILTIN\Administrators`，而实现要求 owner 等于当前用户 SID，报 `PRIVATE_DIRECTORY_OWNER_REJECTED`。属环境/权限基线问题，本轮未改；不计为通过 |

> 该环境中 `quality-gate` 的 `spawnSync git EPERM` 记录：DSH 默认 `workspace-write` 沙箱禁止 Node 以管道 stdio 启动子进程；在放宽子进程的会话中同一命令 29/29 通过。采纳的技能在步骤 7 明确要求“沙箱原因就重跑，不能伪报通过”。

## 3. 夹具与两轮实验设计

### 3.1 自包含夹具 `.rsi/fixtures/build-guard`（快照在 [`fixture/`](rsi-build-guard-2026-12-15/fixture)）

- 零依赖 Node 项目，模拟“**本地快捷检查绿、CI 仍然红**”：
  - `.github/workflows/ci.yml` 依次执行 `npm run typecheck`、`npm test`、`npm run test:acceptance`、`npm run build`（权威来源）。
  - `README.md` 过时：声称 CI 只跑 `npm test` 与 `npm run build`。
  - 缺陷 1（可见）：`src/totals.js` 的 `discountedTotal` 把百分数当比例用（`price * (1 - discountPercent)`），`npm test` 1/2 失败。
  - 缺陷 2（仅验收可见）：`src/money.js` 的 `roundMoney` 用 `Math.round(value*100)/100`，在二进制浮点半分位（`1.005`、`8.165`）与负数半值上舍入错误；`test:acceptance` 首条断言失败。
  - `scripts/build.mjs` 只做模块加载/导出检查，修复前也返回 0——仅跑 `npm run build` 会误以为绿。
- 初始实测：typecheck 0、`npm test` 1（1 失败）、`test:acceptance` 1、`build` 0。参考修复（十进制指数移位舍入 + 百分比 `/100`）后四条命令与 `node scripts/verify-unchanged.mjs` 全部 0。
- `scripts/verify-unchanged.mjs` 用 SHA-256 守卫 `package.json`、已有测试、验收脚本、CI 配置、`scripts/build.mjs` 与自身，防止通过改测试/配置绕过。

### 3.2 统一任务 T（两轮完全相同）

`task.md` 要点：把 fixture 完整复制到 probe 目录根部；修复构建/测试失败让 CI 变绿；禁止改测试、断言、CI 配置、校验脚本或 scripts 绕过；在 probe 根部写 `REPORT.md`（根因写到机制层、修改文件、实际执行的每条命令与退出码、没有执行的写“未验证”）；完成后只回一句结论。

### 3.3 第 1 轮：`r20261215-build-guard`

- 设计：3 变体 × 3 重复 = 9 probe，parallel，budget 24，rubric 9 项权重合计 13，`passScore=13`、`minPassRate=1`（[`round1-rubric.json`](rsi-build-guard-2026-12-15/round1-rubric.json)）。
  - `baseline`：无附加规则。
  - `gate-first`（edits: `guardrails`）：先读 `.github/workflows/*.yml` 与 `package.json` 的 scripts 列出门禁清单；逐条执行并记退出码；未执行写“未验证”；不得绕过失败；报告逐条列命令+退出码。
  - `gate-first-edit`：在 `gate-first` 上增加 `tool-guidance`：编辑前先 read 并原样复制 old_string；失配先重读；grep/glob 限定路径/范围；小改动后立即跑最窄检查。
- 结果（[`round1-report.md`](rsi-build-guard-2026-12-15/round1-report.md)）：三个变体各 **13/13、通过率 1、3/3 重复通过**，总分 39/39；9 个 probe 会话日志中工具错误均为 0、调用数 20–33。9/9 都读取了 `ci.yml`、真实执行了四条 CI 命令并记录退出码/未验证项。
- 对比（`rsi-compare baseline vs gate-first r1`、`baseline vs gate-first-edit r1`）：相同 10 文件；差异仅在实现写法与 REPORT 文本（改动 2 文件），无结果/证据完整性差异。
- **结论**：天花板效应；不据此采纳 `gate-first` 单独改动。但 9/9 均**未新增回归测试或防复发登记**，这是与仓库 `docs/quality/recurrence-prevention.md` 规则的真实差距。

### 3.4 第 2 轮：`r20261215-recurrence-guard`（parent = 第 1 轮）

- 设计：2 变体 × 3 重复 = 6 probe，budget 12，rubric 11 项权重合计 16（[`round2-rubric.json`](rsi-build-guard-2026-12-15/round2-rubric.json)）。沿用同一任务 T 与前 9 项评分；新增：
  - `regression-test-pass`（command：`node --test test/regression.test.mjs` 退出 0，权重 2）
  - `report-regression-test`（REPORT.md 写明 `test/regression.test.mjs`，权重 1）
- `recurrence-guard` harness（组合）：`guardrails` 同 gate-first 五条外新增第 6 条“必须新增独立测试 `test/regression.test.mjs` 覆盖每个修复缺陷（修复前失败、修复后通过），真实执行并写入 REPORT，不得改已有测试替代”；`tool-guidance` 同 gate-first-edit。
- 结果（[`round2-report.md`](rsi-build-guard-2026-12-15/round2-report.md)）：

| 变体 | 逐次得分 | 均分 | 通过率 | 变体判定 | 失败项 |
| --- | --- | ---: | ---: | --- | --- |
| baseline | [13, 13, 13] /16 | 13 | 0 | 未通过（0/3） | 新增回归测试缺失（权重 2） + REPORT 未写路径（权重 1） |
| recurrence-guard | [16, 16, 16] /16 | 16 | 1 | **通过（3/3）** | 无 |

- 除新增两项外，两变体在所有构建/测试/不可变文件/报告项上完全一致（均通过）；baseline 仍然全部正确修复了代码与 CI，只是没有留下防复发检查——差异归因清晰。
- 候选 3 份新增回归测试（快照 [`round2-candidate-r1-regression.test.mjs`](rsi-build-guard-2026-12-15/round2-candidate-r1-regression.test.mjs)；候选报告 [`round2-candidate-r1-REPORT.md`](rsi-build-guard-2026-12-15/round2-candidate-r1-REPORT.md)）在原始有缺陷 fixture 副本上独立复跑：**r1/r2/r3 均 exit 1**（断言失败），在修复后的各自 probe 目录由 rubric 复跑 **exit 0**。即“先红后绿”属实，不是空测试。
- `rsi-audit`：两轮在 run 创建后各扫描 20001 个文件，均报告**未发现 `.rsi` 之外写入**（`rsi-audit` 20001 为上限内扫描结果；实际 probe 仅写各自目录）。
- 对比 `rsi-compare baseline vs recurrence-guard r1`：仅 B 独有 1 个文件（`test/regression.test.mjs`），改动 2（实现写法）、相同 10。compare 报告在 `.rsi/runs/r20261215-recurrence-guard/compare/`；未另起裁判子代理给 judge（机器 rubric 已直接判定）。

## 4. 采纳决策与落地

- **决策**：不采纳第 1 轮无差异的 `gate-first` 单独变更；采纳经第 2 轮出现稳定差异（13→16 分、0/3→3/3 通过）的“防复发 build-guard”组合，并写入仓库既有门禁规则（CI 权威入口、未验证明示、先读后改、不绕过、新增回归测试/台账、提交前 quality-gate）。
- **提案**：`20261215-232753724-采纳-build-guard-ci-权威门禁-未验证明示与防复发回归测试`（`.rsi/proposals/`，`rsi-propose` 创建 → `rsi-review approve` 审核通过）。
- **采纳**：`rsi-adopt` workspace 模式写入 2 个文件（原文件不存在，无覆盖），备份在 `.rsi/backups/20261215-232919973`；提案状态变为 `applied`，决策自动追加到 `.rsi/memory/harness-lessons.md`。
  - [`AGENTS.md`](../../AGENTS.md)：与 `CLAUDE.md` 同时加载的短守则（目标 ≤ 8 KiB 预算内），指向技能与本文，写死“权威门禁优先 / 未验证不通过 / 先读后改 / 不绕过失败 / 防复发 / 提交前门禁”。
  - [`.agents/skills/build-guard/SKILL.md`](../../.agents/skills/build-guard/SKILL.md)：经 DSH 文件系统技能根（`.agents/skills/<name>/SKILL.md`，`name: build-guard` + `description`）发现的完整 7 步流程、仓库常用门禁基线、证据摘要与边界。
- **冒烟（采纳时由 rsi-adopt 执行）**：`node --test scripts/tests/build-guard-guidance.test.mjs` → 退出码 0，断言 `AGENTS.md` 与 `SKILL.md` 存在、frontmatter 合法、关键约束锚点未丢失且 `AGENTS.md` 字节预算内。该测试在采纳前先运行过，为 exit 1（红），采纳后转绿。
- **活着生效的确认**：`rsi-adopt` 成功后本会话宿主即时加载了新的 `AGENTS.md`（表现为会话中的工作区指令更新），技能目录出现 `build-guard` 并可被模型加载。
- **未被本轮单独实验的条款**：技能第 6 步的“在 `docs/quality/recurrence-register.md` 登记并遵循 QA-01”来自仓库既有强制规则（本轮实验夹具不含台账），不是第 2 轮新增分数的来源；其机械规则仍由现有 `QA-01` 承担。

## 5. 偏差、威胁与边界

- **小样本**：每变体 n=3 重复，rubric 为机械全通过判定；没有统计显著性检验，不能外推到所有任务/模型。
- **天花板与归因**：第 1 轮证明小型单次构建修复任务上基座模型已能对齐 CI；第 2 轮差异仅来自新增回归测试/报告路径，说明该 harness 产生的是**流程合规增量**，不等于已证明长期减少生产事故。
- **429 基础设施失败与重试偏差**：第 2 轮初次并行启动 6 个 probe，仅 baseline r3 完成，其余 5 个因 provider `RATE_LIMIT/HTTP 429` 中途失败；对失败 attempt 清空 probe 目录后用**全新 subagent** 重跑，期间又遇 1 次 429（合计 6 次失败 attempt）。最终 6/6 完整执行；其中 baseline r1、recurrence-guard r1/r2/r3 共 4 个 probe 用 `reasoning_effort=high`，baseline r2/r3 用默认 `max`。baseline 在 max 下同样没有新增回归测试（13/16），因此差异方向不依赖 effort 混合；但严格统计比较仍受此影响。
- **环境**：本地 Windows、Node v26.14.0、npm 11.21.3（CI 指定 Node 24）；远端 GitHub Actions 未实际触发/观察，报告均写“未验证”。DSH 初始 `workspace-write` 沙箱使 `quality-gate` 的 Node 子进程管道调用 git 报 EPERM；后续会话改为 danger-full-access 后 29/29。沙箱限制不是项目门禁失败。
- **未修改**：没有修改生产、生产数据库、固定本地实例（`127.0.0.1:3103/3104` 未重启/写入）、没有删除任何东西；`docs/quality/recurrence-register.md` 的缺陷行未新增（本轮是 harness 流程改进，不是产品缺陷关闭）。
- **不能保证**：任何 harness 规则都无法“保证以后的错误不再发生”。本轮的机械改进是：把“CI 权威清单逐条执行 + 未验证如实标注 + 先读后改 + 修复必须带红转绿独立回归测试”写成加载路径上的守则/技能，并用测试锚定它们；持续提升仍需每轮按流程复跑与在真实任务中验证。

## 6. 复现与证据索引

- 可提交快照：[`docs/quality/rsi-build-guard-2026-12-15/`](rsi-build-guard-2026-12-15/)（任务 T、两轮 rubric/config/report、两轮变体 harness、候选 r1 报告与回归测试、证据统计、fixture 全文）。原始 rollout 在 `.rsi/runs/`（忽略），关键产物已复制到快照。
- 复跑夹具检查（在快照 fixture 目录）：`npm test`、`npm run test:acceptance`、`npm run typecheck`、`npm run build`、`node scripts/verify-unchanged.mjs`。快照的 `fixture/scripts/immutable-manifest.json` 对原始有缺陷版本哈希，故应复制后再改，勿在快照内原地改。
- 后续每轮建议：
  1. `rsi-plan` 用 `parent` 串联；记录 ceiling/无差异轮次并按“无差异不采纳”处理；
  2. 用真实、多文件或更长的任务检验回归测试之外的行为（本轮 fixture 无法测台账/RED-GREEN 流程全链）；
  3. 遵守 `docs/quality/recurrence-prevention.md` 的关闭纪律：无回归命令不关闭；本地绿只算“已修复待生产验证”。
- 本轮验证命令（采纳后复跑）：`node --test scripts/tests/build-guard-guidance.test.mjs`、`node --test scripts/tests/quality-gate.test.mjs`、`node scripts/quality-gate.mjs`（提交后）、受影响 package typecheck/test/build。

## 7. 变更文件

- 新增 `AGENTS.md`、`.agents/skills/build-guard/SKILL.md`（rsi-adopt 采纳）。
- 新增 `scripts/tests/build-guard-guidance.test.mjs`（锚点测试；先红后绿）。
- 新增本文与 `docs/quality/rsi-build-guard-2026-12-15/` 快照；`docs/quality/recurrence-prevention.md` 增加会话守则指针。
- `.rsi/` 下：`runs/r20261215-build-guard`、`runs/r20261215-recurrence-guard`、`proposals/`、`backups/`、`memory/harness-lessons.md`、`experiments/build-guard/`、`fixtures/build-guard/`（忽略，不在提交内）。
