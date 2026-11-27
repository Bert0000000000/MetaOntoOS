# Addendum 22 — C8 对象授权路径逐节点复核（2026-11-26T12:40+08:00）

STATUS: DONE

## 结论

- **C8 = PASS**（字段掩码、对象级 allow/deny、路径逐节点授权、不泄露存在性四类证据齐备）。
- ACC-037（C8 唯一剩余子项）关闭 PASS；ACC-043（paths 预检未传 resourceId）关闭 PASS。
- 统计：**46 PASS / 7 PARTIAL / 0 BLOCKED / 0 FAIL**；剩余 PARTIAL：A9、D1、D2、D3、D4、F4、F5；无 blocking finding；总体仍 **不通过**。

## 触发与运行态

- 提交：`98f4d48f fix(ontology): scope path and relation reads to object grants`。
- `npm run dev:status --silent`：`currentRevision=runningRevision=98f4d48f4077cadfee7ca5ccb331e2571de0addd`；3103/3104 healthy。
- 工作树：只有上一轮 acceptance 改动/新增，无产品代码改动（本轮未改代码、未重启、未提交）。

## 独立证据

1. `ontology-kernel-paths-neo4j.test.ts` 独立重跑：**5/5 pass**，日志 `c8-object-grant/path-shared-grant-independent.log`。
   - 新增用例使用真实 Neo4j 图 + 真实 `platformAuthorizer`：p1 有 object grant、p2/p3 无 → path 为空；补 p2/p3 grant → path 1 条；relation 端点缺 p2 grant → 403 `FORBIDDEN`。
2. `shared-domain.test.ts` + `ontology-kernel-platform-authority.test.ts` + `ontology-kernel-platform-service.test.ts`：**26/26 pass**，含 “an object-scoped grant can start a path query from its object but not from another one”。
3. `npm run typecheck --prefix backend`：EXIT 0。
4. 代码核对：
   - `platform-service.ts`：`paths` 预检传 `resourceId='object:<from>'`。
   - `platform-authority.ts`：任意 object grant 时 `relation:read` 放行到参与者检查；`readRelation` 逐 participant `object:read`。
   - `shared/domain.ts`：`hasAnyObjectGrant` 仅用于 relation 端点预检。

## 判定说明

- C8 的“字段掩码”证据在 §24，“对象级拒绝/存在性”证据在 §24/§32，“路径逐节点”证据在本节；四类分别独立复现。
- 运行态 3103/3104 的 `relationCount=0`，没有可构造的关系路径；真实图测试用共享 `platformAuthorizer` 覆盖 shared grant + 部分节点可读，属于测试图证据，不是生产请求。该边界记 P3，不否定 C8 PASS。
- ACC-043 的预检缺口已由 `paths` 传 `from` 修复；对象级 grant 身份可进入逐节点遍历，且无 participant 授权时整条拒绝。

## 文件

- `report.md` §33
- `coverage.json` C8 PASS / summary 46/7
- `findings.json` ACC-037 PASS、ACC-043 PASS
- `c8-object-grant/path-shared-grant-independent.log`
- 本文件
