# 本体中心收敛 Phase 1–4 · 本地交付说明（2026-11-06）

> 分支：`feat/ontology-consolidation-p1`。**本地实现与隔离验收完成，生产发布未执行**；固定实例仍运行旧版本，生产库/内核零写入。

## 1 交付范围

按 [Phase 1–4 计划](../superpowers/plans/2026-11-05-ontology-consolidation-phase1-4.md) 落地：

| Phase | 交付 |
| --- | --- |
| Phase 1 | 唯一内核本体工作台（沿用既有六业务页/九对象页签设计）；整模型不可变版本 + sections 保真；用户写只经内核命令（内部写通道 outbox→`auto-*` draft）；`activateModel` 回滚命令；消费方读源迁移（应用中心/图表/星图/数据中心）；旧建模只读开关与门禁 |
| Phase 2 | 旧建模→内核迁移工具 dry-run（状态机/报告/CLI）；固定实例只读 dry-run=`already-consolidated`（writesPerformed=0）；`--apply` 未实现/未执行 |
| Phase 3 | 单一入口/深链接（object/recognition/data-object/archive）；只读归档 + 导出/校验脚本；识别 create 与 `link-existing`（单来源/多来源/多候选/失败分支）采纳；relation/semantic 采纳；图表实例/抽屉/对象预览切数据中心语义契约；模型级发布影响摘要（含 Breaking>0/多 run） |
| Phase 4 | `legacyModeling.mode` 缺省 `retired`（旧写 410、读/归档保留）；旧 `preview`/`lineage`/`mirror`/`local-sources` 路由与宿主管道删除；旧建模页/dead code/legacy service 收缩；DataCenter/AppPage/注册面板读内核 active 或 registration-context；R1/R2/R3 回滚演练；最终隔离浏览器验收 |

## 2 架构落点

- **内核唯一模型权威**：`OntoKernelModel` 不可变记录 + `ActiveModel` 指针 + 操作幂等；`sections.source` 无损快照，六业务页/九页签均从内核投影。
- **单写通道**：所有模型写经 `OntologyKernelService` 命令；识别采纳/内部变更经 PG `model_sync_intents` outbox → 内核 `auto-*` 内部 draft，不隐式发布；跨存储无全局事务。
- **PG 辅助**：工作区锁/CAS、outbox、识别数据、冻结旧数据归档；不再作为模型权威。
- **边界**：旧写 API 410；archive 只读；数据中心/宿主只经白名单/语义契约访问，无直连 Cypher/SQL 的对外入口。

## 3 验证证据（全部本地隔离）

- **真实数据库 41/41**（一次性库+隔离 namespace）：R1/R2/R3 5/5、采纳 create 5/5、link 成功 4/4、relation/semantic 7/7、模型影响 4/4、注册上下文 4/4、api/modeling/recognition 12/12。
- **浏览器（真实 Playwright，隔离环境）**：Phase 1 工作台 9/9；Phase 3 单一入口/深链接 7/7；采纳 create UI 4/4；最终验收 8/8；link 单来源/双来源/多候选/失败分支；影响摘要 Breaking>0 4/4。
- **本地门禁（合并最新 main 后）**：backend typecheck 0；`npm test` **500/479 pass/18 fail/3 skip**（18 项均为既有环境守卫）；前端 **679/679** + build；宿主 **552 tests / 551 pass / 1 skip**；完整本地 `test:db` **227/205/20/2**（20 项为基线/环境族，已修复合并 main 引起的 openlineage 夹具挂起）。
- 汇总与命令：[phase4-final-local-gates.md](../verification/2026-11-06-ontology-consolidation-e2e/phase4-final-local-gates.md)；各阶段记录见 `docs/development/2026-11-0*-ontology-consolidation-phase*.md`。
- **分支已合入最新 `main@046b0272`**（merge commit `5fd3e682`；冲突 4 文件均为双方新增合并），合并后复跑：backend 500/479/18（环境守卫）、workbench 679/679、host 551 pass/1 skip、聚焦真库 41/41、隔离浏览器 8/8，均通过。合并 main 带来的 `metadata_change_log` 与既有 openlineage 测试夹具不匹配已修复（测试夹具：过滤元数据事件+受控清理 append-only log），完整本地 `test:db` 现可正常跑完：227/205/20（20 项为基线/环境族）。

## 4 如何复验

```bash
# 静态/全量
npm run typecheck --prefix backend
node --test frontend/packages/workbench/tests/*.test.mjs
node --test integrations/dsh-workbench/test/*.test.mjs
npm run typecheck --prefix integrations/dsh-workbench
npm run build --prefix frontend
# 一次性库证据（示例，需私有 Neo4j 配置注入，勿提交秘密）
$env:METAONTOOS_NEO4J_NAMESPACE='verify-<random>'
node .local/scratch-db2.mjs "cd backend && npx tsx --test --test-force-exit tests/ontology-rollback-drill.test.ts"
# 浏览器隔离验收
$env:E2E_BROWSER_SCRIPT='phase4-final-browser.mjs'; node .local/phase3/e2e/run-e2e.mjs
```

## 5 未完成 / 需外部批准（不能宣称生产就绪）

1. **CI**：用户 2026-11-06 已明确**跳过 CI**（本目标验收不依赖 CI）；本地等价门禁全绿并已记录（typecheck/unit/前端/宿主/build/聚焦真库 41/41/浏览器多轮 PASS）。
2. **迁移 apply**：dry-run 已完成；`--apply` 未实现/未执行，需要用户明确批准与迁移窗口。
3. **生产/固定实例**：未 `dev:restart`/重建/生产发布；生产回滚 R1/R2/R3、归档恢复演练未执行（需备份窗口/批准）。
4. **真实上传解析链路**：真实浏览器上传→解析→任务/数据集/面板已验证（`setInputFiles` 85B CSV、真 parser、2 data rows、UI 自动选中，6/6 PASS；host 契约上传 5/5）；但“分析→候选→采纳”的 Python 引擎段因隔离环境无模型推理连接返回 503 `INFERENCE_UNAVAILABLE`（未 mock），采纳链路由 seed 数据另证；真实企业模型 provider 联动未验证。此轮还发现并修复了 retired 误拦识别接入的回归（仅 legacy adopt 保留 410）并补齐了缺失的 UI 文件选择入口。
5. **其余边界**：xlsx/docx/pdf 合法上传已验证（docx 表格既定不解析、pdf 仅文本层；扫描件/加密/损坏未构造）；`LINK_BINDING_CONFLICT`/`LINK_REQUIRED_MAPPING`/`LINK_SOURCE_CHANGED` 浏览器端、失败后修正重试闭环、3+ 候选/候选间依赖；生产数据量下的影响扫描/语义对象 p95 未复测。
6. **旧接口周期删除**：旧写路由保留 410 兼容一个发布周期；`GET /api/ontology/model` 仅 archive 使用（计划允许）。

## 6 结论

本分支已把本体中心收敛的**实现、测试、隔离验收与记录**做到可复核状态；核心约束（内核唯一模型权威、不可变整模型版本+sections、用户写只经内核命令、PG 只读归档/发件箱、单一工作台入口）均有真实数据库或真实浏览器证据。剩余项全部依赖外部审批/生产环境/CI 账单，需用户决策后进入发布阶段。
