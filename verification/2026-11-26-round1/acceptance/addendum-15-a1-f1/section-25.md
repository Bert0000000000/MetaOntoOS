## 25. Addendum 2026-11-26T09:55+08:00 — A1/F1 端到端复核与 G6 证据核对

**触发**：lead 要求核对 Round6 ontology 证据（`acceptance/round6-probes/ontology/report.md`、`summary.json`、`a1-refresh-readback.final.json`、`f1-model-publish.final.json`），判断 A1/F1 是否应从 PARTIAL 改为 PASS；G6 只核对证据、不提前改 G7。

### 25.1 A1：PASS

- 隔离模型 `acceptance-r6-a1-20261125234631` v1 草稿 revision 1，digest `1808ab26c490de5bb70bacd0dbcc9519229b7b875879d80f6f16fecc66ff2d6b`，含 1 个对象类型 `object-5d0285e9-8396-4e28-9d04-7f57e5088ca4`（key `r6-a1-device-20261125234631`）。
- 保存后内核 `GET /ontology-kernel-api/models/acceptance-r6-a1-20261125234631/versions/1?revision=1` → 200；整页刷新后同一请求仍 200，digest 不变；UI 重新打开模型后对象目录可见；active 仍为 `local-ontology/snapshot-5` rev6 digest `111e64f0…`，未被切换。
- 运行态补充读回（`round6-probes/ontology/a1-f1-current.json`，2026-11-26T01:48Z，runtime 2f7f9a3b）：A1 模型仍为 draft rev1、digest 一致、目录条目存在。
- 已知缺陷：首次保存后 UI 立即读回曾 500 `PERSISTENCE_FAILED`（cause `select state from metaontoos_shared.workspaces ... for share`，57014），但内核已 committed rev1，随后/刷新后读回 200。根因是 Drizzle 包装错误令 `databaseBusy` 只看外层 code，lead 已在 `0a80bca0` 修复并加 LINT-08；本次未再执行写路径复跑，记为 ACC-038 P3。该偶发 500 不改变 A1 的“保存持久化 + 刷新可读回 + UI 可重开”判据，A1 判 PASS。

### 25.2 F1：PASS

- 隔离模型 `acceptance-r6-f1-20261126000349` v1：2 个对象类型、1 个属性、1 个关系；draft rev2、published rev3，digest 均为 `7934e389d166a4227f861d0f6a51aafae578601ad8f2509ecc81e1f3cab20368`。
- 关系 `relations-8f01a2fd-e82f-4e00-8b9b-804a896d9c18` 设备归属产线，A→B、forward、n:1；属性 `property-40a65983-eae5-42fb-bf7d-815560bc9ad4` 设备编号；对象 A/B 分别为 `object-f4cad2e8…`、`object-6c281cc3…`。
- 发布为显式 UI 动作（发布版本→确认发布）；POST `/commands` 200；GET versions/1?revision=3 200；catalog 200 中该模型 entry 存在（2 objectTypes / 1 relationType，digest 匹配）；objects 查询 200、model.digest 匹配、items=[]（无事实数据，符合预期）；active 未切换。
- 当前只读复核（`round6-probes/ontology/catalog-current.json`，runtime 2f7f9a3b）：catalog 的 `models` 数组包含 `acceptance-r6-f1-20261126000349@1`，active/activeInModel=true、workspaceActive=false、objects=2、relations=1，digest 一致。此前脚本误读 `items` 字段得到的空列表不是产品缺陷。
- 小缺口（不影响 F1 PASS）：关系 `key` 未持久化；发布成功 notice 延迟约 60s；首次尝试亦遇同源 500 后重试通过。均记为 P3/后续改进。

### 25.3 G6：保持 PARTIAL

- `g6-git-hygiene.json` 显示：分支正确；12/12 最近提交符合 Conventional Commits；15 个证据文件秘密扫描 0 命中；两个预存未跟踪脚本仍在；无 git 写操作。
- 但其机器 `criteria` 为 `noTrackedModifications=false`、`headMatchesRunningInstance=false`、`workingTreeOnlyRound6Files=false`，顶层 **`pass=false`**；快照时工作树有 15 个已跟踪修改 + 31 个未跟踪条目（多来自并行会话）。Round6 ontology 报告表头写 G6 PASS，与其自身机器 JSON 矛盾。
- 因此 G6 继续 PARTIAL，不升级；G7 按 lead 要求待 GitHub 更新后另验，本次未改。

### 25.4 统计与边界

- A1/F1 由 PARTIAL 升 PASS，A–G 为 **36 PASS / 17 PARTIAL / 0 BLOCKED / 0 FAIL**；无 blocking finding；总体仍 **不通过**。
- 本段仅读证据与两个只读探针（`a1-f1-current.json`、`catalog-current.json`），未改产品代码、未提交、未重启；A1 的写路径回归未复跑（ACC-038 P3），F1 关系 key/发布提示延迟为 P3。
