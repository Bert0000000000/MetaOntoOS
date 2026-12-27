# 防复发机制（缺陷台账 + 回归门禁 + 复盘）

> 用户明确要求：**同样的错误不能犯第二次**。本文说明 MetaOntoOS 项目如何把一次缺陷变成一道永久防线。
> 配套文件：[缺陷台账](recurrence-register.md)、合并门禁 `scripts/quality-gate.mjs`、演示就绪门禁 `scripts/demo-gate.mjs`、技术约束 [technical-constraints.md](technical-constraints.md)。

## 1 三条硬规则

1. **没有回归检查的缺陷不得关闭。** 回归检查必须是「可自动执行的命令」：测试用例、quality-gate 规则或演示门禁检查项。写「已知悉」「后续关注」不算。
2. **未验证不等于通过。** `skip`、环境守卫跳过、未配置真库、采集失败、接口 404/503，一律记 `未验证`，不能当绿。
3. **本地通过 ≠ 生产通过。** 本地绿只能是 `已修复待生产验证`；演示/生产环境复跑通过、且回归检查进入 CI，才是 `已关闭`。

这三条分别由三处机械保证：`QA-01`（台账与命令）、`demo-gate`（环境判据与覆盖度）、CI 的 `node --test` 与 `test:db`（真跑）。

## 2 缺陷生命周期

```
发现/报告 → 定级（P0/P1/P2）→ 登记台账（含现象+证据）
   → 修复（先写失败用例，再改代码）
   → 回归检查落地（测试/门禁，写进台账「防复发检查（命令）」列）
   → 本地复跑（绿）→ 状态=已修复待生产验证
   → 演示/生产复跑（绿）→ QA-01 通过 → 状态=已关闭
   → 复盘：输出「同类错误检查清单」，并入第 6 节模板
```

### 2.1 关闭判定（逐条打勾才算关闭）

- [ ] 台账有现象、根因、修复三段，且根因不是「没测到」这种同义反复；
- [ ] 「防复发检查（命令）」列有可直接复制执行的命令，且当前输出为绿（或明确标注生产待验证）；
- [ ] 该命令引用的测试文件真实存在（`QA-01` 校验）；
- [ ] 命令已进入现有门禁集合：`npm test --prefix backend`、`npm run test:db --prefix backend`、`node --test scripts/tests/*.test.mjs`、`node scripts/quality-gate.mjs` 或演示验收清单；
- [ ] 若缺陷是「环境/数据状态」类（如生产无 active、演示数据污染），另有环境判据命令（`demo-gate`）并记录实测输出；
- [ ] 复盘清单已更新，写明「这类错误下次怎么在 5 分钟内发现」。

### 2.2 状态与责任

| 状态 | 含义 | 允许的下一步 |
| --- | --- | --- |
| 未修复 | 已确认、有红证据 | 修复或明确降级理由 |
| 已修复待生产验证 | 本地回归绿，生产未复跑 | 生产/演示环境按命令复跑 |
| 已关闭 | 生产复跑绿 + 回归入 CI + 复盘完成 | 只允许被新证据重开 |
| 搁置 | 明确不修 | 记录风险与影响面，每轮验收复核一次 |

## 3 三层防线

| 层 | 工具 | 抓什么 | 什么时候跑 |
| --- | --- | --- | --- |
| 定点回归 | `backend/tests/*.test.ts`、`scripts/tests/*.test.mjs` | 某条缺陷的具体机制（锁、口径、回落、溢出） | 每次改动相关模块 |
| 增量合并门禁 | `scripts/quality-gate.mjs`（MIG/NET/DA/LINT/LOCK/REL/**QA-01**） | 历史事故的机械锚点：迁移漂移、白名单漏配、锁模式、台账关闭规则 | 每次合并前（CI `quality-gate` job） |
| 演示就绪门禁 | `scripts/demo-gate.mjs`（CLEAN/CONSIST） | 环境与数据状态：五中心污染、版本错位、实例为空、应用不足 | 演示前、每轮验收、生产复跑 |

三层缺一不可：单测证明代码对，quality-gate 证明没被改回去，demo-gate 证明**当前这套数据与环境**能演。

## 4 演示就绪门禁（`scripts/demo-gate.mjs`）

### 4.1 用法

```bash
# 本地固定实例（自动 dev-login，只读）
node scripts/demo-gate.mjs

# 只跑清洁度 / 只跑版本一致性 / 只跑发布后可用性
node scripts/demo-gate.mjs --only cleanliness
node scripts/demo-gate.mjs --only consistency
node scripts/demo-gate.mjs --only publish --expect "物料=24,库存=48,供应商=8"

# 生产/腾讯云（复用浏览器会话 Cookie，只读）
METAONTOOS_SESSION_COOKIE='metaontoos_session=…' \
  node scripts/demo-gate.mjs --base https://<演示域名> --prefix /metaontoos-platform

# 离线复评同一份证据（CI/评审用）
node scripts/demo-gate.mjs --from verification/demo-gate/<时间戳>/report.json
```

退出码：`0` 全绿；`1` 有 FAIL（不干净/不一致）；`2` 有 UNVERIFIED（覆盖不足或实例不可达）或执行错误。
默认把 `report.json` + `report.md` 写到 `verification/demo-gate/<时间戳>/`，`--no-evidence` 可关闭。

### 4.2 清洁度规则（CLEAN）

阻断级（命中即 FAIL）：`ZZ-`、`R7BIG`、`R8`、`F4`、`C8`、`验收`、`测试`。
告警级（只提示）：`probe` 版本、`r3-*`、`r4c`/`r5c`/`r7` 系列、`acceptance-` 前缀。

采集面：本体中心（生效模型、注册上下文）、版本列表、数据中心（数据服务、数据目录、业务对象目录、业务对象首屏）、应用中心（应用、提案）、AI 中心（员工、知识文档）、共享配置（成员/角色/策略）。
**覆盖度也是判据**：五中心或版本列表任一没有可读采集项，总判定升为 UNVERIFIED，不允许「没扫到 = 干净」。

规则刻意加边界断言（`(^|[^A-Za-z0-9])r8(?![A-Za-z0-9])`），避免把 UUID 里的 `f4`/`c8` 当成标记；由此漏掉 `r8x-…` 这类命名时，由告警级 `LEGACY_SERIES` 兜底提示。

### 4.3 版本一致性（CONSIST）

| 检查 | 判据 | 对应缺陷 |
| --- | --- | --- |
| C1 | `registration-context` 200 且带 modelId/version | PROD-01 |
| C2 | 有生效模型且有对象类型 | PROD-01 |
| C3 | 生效版本业务对象实例总数 > 0 | P0-1 |
| C4 | 每个启用中的语义数据服务 `source.modelVersion` = 生效版本 | P0-1 / LB-02 |
| C5 | 已发布应用 ≥ 3 | P0-3 |
| C6 | 物料 / 库存 / 供应商在生效版本各 > 0 条实例 | P0-1 |

C4 是「数据在 23.1、生效是 snapshot-5」的机械探测器；C6 是「点开是空的」的机械探测器。

### 4.4 发布后数据可用性（PUBLISH）

发布动作本身是演示最容易翻车的一步：dress 里发布 1.1 后 active 数据读 0（P0-A），而页面把 0 渲染成“共 0 项”，等于当着客户面把发布讲成事故。

| 检查 | 判据 | 对应缺陷 |
| --- | --- | --- |
| PUBLISH-01 | 发布后 active release 数据面：物料/库存/供应商 = 期望计数（演示基线 24/48/8），任何一项 0 或不等即 FAIL | P0-A |
| PUBLISH-02 | 显式 pin 在 1.0 的语义服务仍能按 1.0 读到同样计数（显式版本契约、不自动升级） | P0-A |
| PUBLISH-03（后端） | `publishObjectRelease` 提交后自检：发布前有数据、发布后 0 条 → 回滚 active 并返回 409；类型删除、平台 schema 变化同样阻断 | P0-A（Atlas 设计） |
| PUBLISH-04（读回） | 执行提案后同一数据面读回目标值（`INV-0003` = 25）与回执 ID；只断言回执状态不算通过 | P0-C |

```bash
# 发布 1.1 之后立刻跑（独立只读验证，不依赖浏览器）
node scripts/demo-gate.mjs --only publish --expect "物料=24,库存=48,供应商=8"
```

接入方案（三层，缺一不可）：

1. **后端硬门禁**（Keel，Atlas 设计）：发布提交后在同一命令里查 release 数据面，0 条则回滚 active + 409，错误码可读（如 `RELEASE_DATA_UNAVAILABLE`）。
2. **demo-gate 独立复核**（本仓已实现）：发布后由 Forge 的 dress 脚本或验收人执行上面的命令；它是只读的，不复用后端自检结论，避免“自己判自己”。
3. **quality-gate 静态锚点**（第二批，待 Keel 落地后加）：在 `quality-gate.mjs` 增加 `LINT-09` 锚点（回滚调用 + 错误码 + 发布前基线比较），防止门禁代码被悄悄删回；本批先登记，不提前加会误报的锚点。

边界：`paths` 仍留在语义实例面；类型删除只在 release 页隐藏，旧 release 仍可显式读；`semanticTable.revision` 仍是内核对象修订，平台修订另加可选字段，不再用 `?revision=2` 冒充。发布后计数必须来自与页面同一批 `objectId`，不能拿 1.0 的 gate 21/21 当 1.1 的覆盖。

## 5 新增缺陷时怎么防复发（五步）

1. **先复现**：写最小复现（命令 + 输入 + 实际输出），不靠推断。
2. **先红后绿**：加一个当前必然失败的测试/门禁检查，再改代码让它绿。
3. **登记**：在 [缺陷台账](recurrence-register.md) 加一行，命令列写可直接跑的那条。
4. **入集合**：确认命令在既有的 `npm test` / `test:db` / `node --test scripts/tests` / `quality-gate` 里真被执行；没进集合的测试等于没有。
5. **复盘**：按第 6 节 30 分钟出清单，回答「为什么这次没被拦住、下次 5 分钟内怎么发现」。

## 6 每轮验收后 30 分钟复盘模板

> 每轮验收（本地或生产）结束后 30 分钟内完成，产出贴到本轮 `docs/development/` 或验收报告末尾。

```markdown
### 复盘 YYYY-MM-DD · 轮次/环境

**1. 本轮新增缺陷（台账编号）**
- P0-x / PROD-xx：一句话现象 + 首个证据（命令或截图路径）

**2. 根因（5 Whys，写到机制层）**
- 为什么发生：…
- 为什么没在上一道门禁拦住：…

**3. 为什么以前没发现（防线缺口分类）**
- [ ] 没有测试覆盖这条路径
- [ ] 有测试但不在 CI/门禁集合里（空转、被 skip、环境守卫）
- [ ] 有测试但断言口径错（把部分当全量、把草稿当发布）
- [ ] 环境/数据状态类问题，代码测试管不到
- [ ] 有门禁但基线为空/取错（如合并基线=HEAD 导致空转）

**4. 新增防线（必须具体到命令）**
- 测试：`…`（先红后绿证据：…）
- 门禁：`…`
- 台账编号：…

**5. 同类错误检查清单（本轮新增/更新）**
- [ ] 改读路径：是否还有 `FOR UPDATE` 持锁跨网络调用？命令：…
- [ ] 改分页/聚合：>1000 行、633 行、空集、单行边界是否有用例？
- [ ] 改发布/版本：生效版本、服务绑定版本、预览实例来源是否一致？命令：`node scripts/demo-gate.mjs --only consistency`
- [ ] 改环境数据：五中心首屏是否出现测试前缀？命令：`node scripts/demo-gate.mjs --only cleanliness`
- [ ] 新增测试：是否出现在 `npm test` / `test:db` / `node --test scripts/tests/*` 的实跑清单里？
```

### 6.1 首批共性检查清单（来自已发生缺陷）

| 类别 | 典型错误 | 5 分钟发现方法 |
| --- | --- | --- |
| 版本/数据错位 | 生效版本与数据绑定版本不同（P0-1、PROD-01、LB-02） | `node scripts/demo-gate.mjs --only consistency`；看 C4/C6 |
| 发布后数据断裂 | 发布新版本后 active 读 0、服务仍 pin 旧版（P0-A） | 发布后立刻跑 `node scripts/demo-gate.mjs --only publish --expect "物料=24,库存=48,供应商=8"`；再浏览器验一遍分页与版本标签 |
| 回执当生效 | 执行回执成功但读回不变（P0-C） | 同一数据面读回目标值（如 25）+ 回执 ID；只断言回执状态不算通过 |
| 跨账号执行 | planner 确认、warehouse 执行被契约拒绝（P0-B） | 用 runbook 规定的同一账号走确认+执行，并把该路径写进 dress 步骤 |
| 环境不干净 | 测试数据抢首屏（P0-2） | `node scripts/demo-gate.mjs --only cleanliness`；看命中明细 |
| 并发/锁 | 读路径 `FOR UPDATE` 跨网络往返（P1-04） | `rg -n "for\('update'\)" backend/src/<模块>` + 对应并发用例 |
| 数据正确性边界 | 固定截断、固定放大精度（P1-01、PROD-02） | 找 `limit:`、`10^N`、`sumDigits` 等常量，补 >1 页/大数用例 |
| 回落与兜底 | published 读回落内部草稿（LB-02） | 搜 `internalDraft()` 的调用点，确认只在 draft 路径 |
| 门禁空转 | 合并基线=HEAD、diff 为空仍然「通过」 | 看 `node scripts/quality-gate.mjs` 输出的「合并基线」与变更数 |
| 未验证被当通过 | skip / 无库 / 采集失败 | 统一用「未验证」状态，验收报告里单列 |

### 6.2 应用中心 2.0 同类错误检查清单（来自 2026-12-27 本地验收）

| 类别 | 典型错误 | 5 分钟发现方法 |
| --- | --- | --- |
| 重挂载幂等与恢复 | 只保证 `app-open` 事件不重复，却因事件被抑制而漏掉重挂载后的表格读取；用户刷新/身份水合后看到空表或旧数据 | 跑 `node --test frontend/packages/workbench/tests/application-studio.test.mjs`，同时看“同运行事件一次”和“挂载仍读表一次”；浏览器刷新步骤断言数据行数和 query 次数。重挂载恢复读不能只依赖事件规则 |
| 多动作绑定隔离 | 运行台/预览/表单/表头仍读应用顶层单动作；切页或旧请求晚到后把旧绑定数据/提案写进新页面；任一绑定漂移却只让该绑定失效 | 跑 `node --test frontend/packages/workbench/tests/application-multi-binding.test.mjs` 与 `cd backend && METAONTOOS_ACCEPTANCE_MUTATIONS=true npx tsx --test tests/application-multi-action.test.ts`；逐项确认每页 tuple、请求序号/绑定 key、提案恢复所属页 |
| 发布定义冻结 | 只校验第一绑定/主对象，忽略第二动作的表单字段、列或提供方；存储篡改后可越过契约 | 对每个绑定分别改字段来源/动作/列/流程验证整应用 `APPLICATION_APP_STALE`，恢复后再次可用；真实 DB 测试还要保留顶层与 bindings[0] 不一致的拒绝用例 |
| 直达链接与恢复 | 链接依赖 sessionStorage 才生效；宿主剥 `panel` 后刷新落回首页；无效 `app` 选择中心或把草稿当运行台 | 跑 `node --test frontend/packages/workbench/tests/application-deeplink.test.mjs integrations/dsh-workbench/test/workbench-deep-link.test.mjs`；浏览器清 sessionStorage 后打开链接，再验证显式其他 panel 优先与 published+builder 门槛 |
| 新契约类型声明 | 新建可导入 `.mjs` 未补 `.d.mts`，引用方 typecheck 报 TS7016；JS 单测看不出来 | 同轮运行 `npm run typecheck --prefix frontend/packages/workbench` 与 `npm run typecheck --prefix integrations/dsh-workbench`；检查同目录声明文件 |
| 迁移后的旧基线 | 新迁移加了表/列，旧测试仍硬编码旧 schema 数量/清单；失败可能被误当实现回归或直接改断言掩盖 | 跑真实库 `cd backend && METAONTOOS_ACCEPTANCE_MUTATIONS=true npx tsx --test tests/application.test.ts`；对照迁移清单逐表核对，保留独立的新功能回归，不以删测试换绿 |
| 测试类型替代真实链路 | 浏览器 E2E 全绿被写成“后端持久化/生产通过”；DSH 临时目录/ACL/专用库环境失败被静默吞掉 | 报告分开列浏览器拦截 mock、真实 PG 定向、全量环境失败、远程 CI/生产未验证；只把实际执行的命令与退出码写成证据 |
| 不可变发布版本与固定运行 | 再次发布/退役后旧运行按新定义展示或处理事件；版本号先于事务提交出现；旧发布无版本记录导致新会话打不开；懒快照被重试重复写入 v1；版本读取跨应用/跨版本返回错实体；非旧版运行错误回退当前应用定义 | 跑 `cd backend && METAONTOOS_ACCEPTANCE_MUTATIONS=true npx tsx --test tests/application-runtime.test.ts tests/application-domain.test.ts tests/application-multi-action.test.ts`；检查发布写 app 与版本 insert 在同一事务、版本表 RLS + 仅 SELECT/INSERT、版本读取校验 appId/version/snapshot 自洽；同场景分别验活动会话刷新、关闭重开新版本、查看历史旧版本；旧发布懒快照仅一次；用真实 DB 复验而非只看浏览器 mock |
| 发布夹具与正式契约边界 | 浏览器夹具模拟“再次发布”却直接被当成真实发布链路；字段定位/标题后缀不准时改产品断言；接口类型/响应校验未补导致读回失败 | 浏览器版本夹具只用于 UI/请求边界，版本递增与事务写入必须另有真实 PG 用例；断言标题后缀前对照正式发布返回；新增只读版本 API 同轮补响应校验、`.d.mts`、service 单测并跑 typecheck；保留 22 步 E2E 最终日志与 `e2e-result.json` 边界说明 |

## 7 记录与责任

- 台账与本文的每次变更走 Conventional Commits（`docs(quality): …`）。
- `QA-01` 是机械底线，不替代人工判断；人工判断以本节的复盘模板留痕。
- 演示/生产环境判据命令与输出统一存 `verification/`，便于复签与追溯。

## 8 会话级构建守则（RSI build-guard，2026-12-15 采纳）

> 机械锚点：`scripts/tests/build-guard-guidance.test.mjs`（随源测试集合执行）；完整实验、实测与边界见 [2026-12-15-rsi-build-guard.md](2026-12-15-rsi-build-guard.md)。

- 根 `AGENTS.md` 与技能 [`.agents/skills/build-guard/SKILL.md`](../../.agents/skills/build-guard/SKILL.md) 要求：以 CI 配置为权威门禁逐条执行并记录退出码；未执行/跳过写“未验证”；先读后改；不修改测试/CI/校验脚本绕过；每个缺陷修复必须新增“修复前红、修复后绿”的独立回归测试或 quality-gate 规则并登记台账。
- 该守则由 RSI 第 2 轮对照实验支持（baseline 13/16、0/3 通过 vs recurrence-guard 16/16、3/3 通过），但只是流程合规增量，不构成“错误不再发生”的保证；本地绿仍只算“已修复待生产验证”。
