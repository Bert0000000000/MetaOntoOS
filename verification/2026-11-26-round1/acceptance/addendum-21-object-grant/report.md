STATUS: DONE

# Addendum 21 — A11/C8 对象级授权独立复核

日期：2026-11-26T12:15+08:00
触发：lead m03935；只读复核，只写 `verification/2026-11-26-round1/acceptance/**`；未改产品代码、未提交、未重启、未合并。

## 结论

- **A11 = PASS**：字段掩码 + 对象级 allow/deny + 不存在对象同拒绝，均已由后端 `evaluateAccess`/`object:<id>` grant 生效，绕过 UI 直调 API 仍按对象判定。
- **C8 = PARTIAL（仅剩一个子项）**：字段掩码、对象拒绝、不存在对象同拒绝、路径整体拒绝均 PASS；真实 Neo4j 路径测试 4/4 证明隐藏中间节点会丢弃路径，但该测试未走 shared object grant，且运行态 `relationCount=0`，无法构造“shared object grant + 部分节点可读”的运行态路径。
- 统计：**45 PASS / 8 PARTIAL / 0 BLOCKED / 0 FAIL**，无 blocking finding，总体验收仍 **不通过**。
- 剩余 PARTIAL：A9、C8、D1、D2、D3、D4、F4、F5。

## 证据

### A11 对象级 allow/deny（独立运行）

探针：`tools/probe-c8-object-grant.mjs`；独立结果：`c8-object-grant/result-independent.json`（日志 `c8-object-grant/independent.log`，2026-11-26T04:11:02Z–04:12:51Z，verdict=true）。

- 临时身份仅 `ontology:read` + `object:<A>:read`：
  - A `src_0307ca837e3e77c46d0d4c2a211e62829300bddd11f58f608a41a5f2326928b4` → **200**，`values` 非空；
  - B `src_03bbe69b8ed5e2a24c2b29c6c4b6a40a2e8ba79c9c66d6c652944d62a6a553f6` → **403 FORBIDDEN**；
  - 不存在对象 `obj-missing-*` → **403 FORBIDDEN**，与 B 同 code、同文案，`sameDenial=true`；
  - cleanup：member/role 均 disabled。
- 代码：`backend/src/shared/domain.ts` 的 `objectResourceId`/`hasObjectGrant` 允许 `object:<id>` grant（未登记 resource 也可发布）；`platform-authority.ts` 对象分支先走 grant、不回落 centre；`platform-service.ts:139` 的 `object()` 传入 `resourceId=id`。
- 测试：`shared-domain.test.ts` + `ontology-kernel-platform-authority.test.ts` → 15/15；`ontology-kernel-platform-service.test.ts` → 10/10（含 object-scoped grant allow/deny）；`npm run typecheck --prefix backend` → 0；quality gate 27/27。

### C8 路径检查与剩余缺口

- 字段掩码：§24 独立运行态 PASS（7 列省略 name，未批准 403，非输出列过滤 422）。
- 对象拒绝/存在性：§24 独立运行态 PASS（真实/假对象同 403 同文案，catalog 403，`sameDenial/noExistenceLeak=true`）。
- 路径整体拒绝：§24 合法参数 `/paths` → 403 已进入授权判定。
- 真实 Neo4j 路径测试独立重跑：`ontology-kernel-paths-neo4j.test.ts` → **4/4 pass**（正常链返回；隐藏中间节点 p2 后路径为空；深度限制不破坏图），日志 `c8-object-grant/path-neo4j-independent.log`。但测试使用合成图 + 测试 authorizer，未走 shared `evaluateAccess`。
- 运行态对象 grant 探针 `relationCount=0`，本机无可构造关系路径；且 `platform-service.ts:110-111` 的 `paths` 预检 `readAccess` 未传 `resourceId`，只有对象级 grant、无 centre `data:read` 的身份会在逐节点遍历前被中心级要求拒绝（ACC-043 P2）。因此“共享 object grant + 部分节点可读”的运行态逐节点校验未构造，C8 保持 PARTIAL 仅此子项。

## 运行态/revision 说明

- `currentRevision=248eba04`（`6396a0ed` 之上的 test-only 提交）；`runningRevision=5a85872f`。
- 后端进程启动于 12:00:38，早于 `6396a0ed` 提交时间 12:06:14；但后端以 `tsx src/main.ts` 运行工作树源码，12:11 独立探针实测到对象级 grant 行为，说明进程加载的是同一份工作树代码，非 `5a85872f` 旧语义。该标签漂移记 ACC-044 P3，不作为证据否定。

## 产物

- `addendum-21-object-grant/report.md`、`addendum-21-object-grant/section-32.md`
- `c8-object-grant/result-independent.json`、`c8-object-grant/independent.log`、`c8-object-grant/path-neo4j-independent.log`
- `c8-object-grant/result-lead.json`（lead 原始结果，含中文 mojibake，仅作对照）
- `c8-object-grant/path-neo4j.log`（lead 日志）

## 边界

未重启、未改产品代码、未新增关系数据；对象 B/不存在对象的 403 同文案证明不泄露存在性；真实路径测试不能替代 shared object grant 的运行态关系路径证据。A11 PASS 仅指对象读取授权；C8 的路径组合仍保留 PARTIAL。
