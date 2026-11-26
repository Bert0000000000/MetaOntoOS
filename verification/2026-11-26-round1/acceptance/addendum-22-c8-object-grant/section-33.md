## §33 Addendum 2026-11-26T12:40+08:00 — C8 对象授权路径逐节点复核升 PASS

- **触发**：提交 `98f4d48f fix(ontology): scope path and relation reads to object grants`；运行态 `currentRevision=runningRevision=98f4d48f4077cadfee7ca5ccb331e2571de0addd`，3103/3104 healthy。
- **产品实现**：
  - `backend/src/ontology-kernel/platform-service.ts`：`paths` 预检传入 `resourceId='object:<from>'`（`this.run(...,'object:read',q.from)`），对象级 grant 身份不再被 centre-wide 预检挡住。
  - `backend/src/ontology-kernel/platform-authority.ts`：存在任意 object grant 时 `relation:read` 放行到参与者检查，不再要求 centre `data:read`；`readRelation` 仍对每个 participant 执行 `object:read`，无授权则整条拒绝。
  - `backend/src/shared/domain.ts`：新增 `hasAnyObjectGrant`，仅用于 relation 端点预检，不替代逐 participant 的对象授权。
- **独立复核**：
  - `ontology-kernel-paths-neo4j.test.ts` 独立重跑 **5 tests / 5 pass / 0 fail**（日志 `c8-object-grant/path-shared-grant-independent.log`）。新增用例使用真实 Neo4j 图 + 真实 shared `platformAuthorizer`：p1 有 object grant、p2/p3 无 → path 空；补 p2/p3 grant → path 1 条；relation 端点缺 p2 grant → **403 FORBIDDEN**。无存在性泄露。
  - `shared-domain.test.ts` + `ontology-kernel-platform-authority.test.ts` + `ontology-kernel-platform-service.test.ts` 独立重跑 **26 tests / 26 pass / 0 fail**，含 “object-scoped grant can start a path query from its object but not from another one”。
  - `npm run typecheck --prefix backend` → **EXIT 0**。
- **判定**：
  - C8：**PASS**。字段掩码（未批准 403、7 列省略 name、非输出列 422，§24）、对象级 allow/deny（A 200 / B 与不存在对象 403 同文案，§32）、路径逐节点授权（5/5，真实图 + shared authorizer）均已独立复现。
  - ACC-043（paths 预检未传 resourceId）**关闭 PASS**；ACC-037（C8 仍缺 shared grant 路径）**关闭 PASS**。
  - 统计：**46 PASS / 7 PARTIAL / 0 BLOCKED / 0 FAIL**；剩余 PARTIAL：A9、D1、D2、D3、D4、F4、F5；无 blocking finding；总体仍 **不通过**（核心项未全部 PASS）。
- **边界**：运行态 `relationCount=0`，真实图路径证据来自测试专用 Neo4j 图（共享 `platformAuthorizer`），不是 3103/3104 生产请求；该测试恰好覆盖 shared grant + 部分节点可读场景。生产身份/会话层与运行态图数据仍无关系路径样本，记 P3 证据边界，不否定 C8 PASS。
