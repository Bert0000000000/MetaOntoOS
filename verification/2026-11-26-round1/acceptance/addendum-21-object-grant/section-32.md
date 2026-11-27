## 32. Addendum 2026-11-26T12:15+08:00 — A11 对象级授权升 PASS；C8 仅剩运行态 shared object grant 路径逐节点未构造，仍 PARTIAL

- 触发：lead m03935（commit `6396a0ed feat(shared): authorize individual semantic objects explicitly`）；仅只读复核并写 `acceptance/**`，未改产品代码、未提交、未重启、未合并。
- 产品实现：`backend/src/shared/domain.ts` 增加 `objectResourceId`/`hasObjectGrant` 与 `object:<id>` grant 发布校验；`backend/src/ontology-kernel/platform-authority.ts` 对 `object:read`/`object:write` 先走对象级 grant，命中后不回退 centre 权限，仍校验 `hiddenFields`/`scope`；`backend/src/ontology-kernel/platform-service.ts` 的 `object()` 把 objectId 作为 `resourceId` 传入预授权。
- 运行态：`currentRevision=248eba04`（`6396a0ed` 之上的 test-only 提交）；`runningRevision=5a85872f`。后端进程启动于 12:00:38，先于 `6396a0ed` 的提交时间 12:06:14；但后端由 `tsx src/main.ts` 直接运行工作树源码，12:11 独立探针实测到对象级 grant 行为，说明进程加载的是同一份工作树代码，而不是 `5a85872f` 的旧语义。该 revision 标签漂移记 ACC-044 P3，不作为证据否定。
- 独立探针（`tools/probe-c8-object-grant.mjs`，输出保存为 `acceptance/c8-object-grant/result-independent.json`，日志 `independent.log`）：
  - 临时身份仅 `ontology:read` + `object:<A>:read`；A `src_0307…` 直调 `/semantic-data-api/objects/A` → **200**，`values` 非空；
  - B `src_03bbe…` → **403 FORBIDDEN**；不存在对象 `obj-missing-*` → **403 FORBIDDEN**，与 B 同 code/同文案，`sameDenial=true`；
  - cleanup：member/role 均 disabled；无 centre data read 仍不能读取 B/不存在对象，A 的 allow 来自对象级 grant。
- 自动化证据：`shared-domain.test.ts` + `ontology-kernel-platform-authority.test.ts` → **15/15 pass**；`ontology-kernel-platform-service.test.ts` → **10/10 pass**（含 object-scoped grant allow/deny）；真实 Neo4j 路径测试 `ontology-kernel-paths-neo4j.test.ts` → **4/4 pass**（正常链返回、隐藏中间节点路径为空、深度限制不破坏图；独立日志 `c8-object-grant/path-neo4j-independent.log`）；`npm run typecheck --prefix backend` → 0；`node scripts/quality-gate.mjs` → **27/27 pass**。
- **A11 判 PASS**：字段掩码此前已 PASS；对象级 allow/deny 现由后端 `evaluateAccess` 的 `object:<id>` grant 生效，直调 API 时 A 允许、B/不存在对象同拒绝且不可区分，符合 A11 的“对象级授权 + 绕过 UI 仍被拒绝”。A11 从 PARTIAL 升 PASS，统计 +1。
- **C8 仍判 PARTIAL（仅一个子项）**：字段掩码、对象拒绝、不存在对象同拒绝、路径整体拒绝均 PASS；真实 Neo4j 路径测试证明实现会在隐藏中间节点时丢弃整条路径。但该测试使用合成图 + 测试 authorizer，未走 shared `evaluateAccess` 的 object grant；运行态 `result-independent.json` 的 `relationCount=0`，本机没有可构造的关系路径，无法证明“共享 object grant + 部分节点可读”的运行态逐节点授权。另 `platform-service.ts:110-111` 的 `paths` 预检调用 `readAccess` 时未传 `resourceId`，因此只有对象级 grant、没有 centre `data:read` 的身份会在进入逐节点遍历前被中心级要求拒绝；这是 ACC-043 P2，不是已证明越权，但使该场景无法按原设计验证。
- 统计：**45 PASS / 8 PARTIAL / 0 BLOCKED / 0 FAIL**（A11 PARTIAL→PASS；C8 仍 PARTIAL）。剩余 PARTIAL：A9、C8、D1、D2、D3、D4、F4、F5。无 blocking finding；总体仍 **不通过**。
- findings：ACC-009 A11 → PASS/closed；ACC-037 C8 更新为仅运行态 shared grant 路径未构造；新增 ACC-043 P2（paths 预检未传 objectId）、ACC-044 P3（运行态 revision 标签漂移）、ACC-045 P3（lead result.json 中文 mojibake，已由独立 result-independent.json 修正）。
- 边界：未重启、未改产品代码、未新增关系数据；对象 B/不存在对象的 403 同文案证明不泄露存在性；真实路径测试不能替代 shared grant 的运行态关系路径证据。
