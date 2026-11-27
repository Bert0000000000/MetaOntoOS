## 24. Addendum 2026-11-26T09:45+08:00 — C8 字段掩码 / 对象拒绝 / 存在性不泄露 / 路径查询拒绝独立复签

**触发**：`2f7f9a3b fix(data): mask hidden service columns before projection`；随后 lead 提交（amend 后）`4ac0bbc3 fix(data): restrict service filters to visible output columns`，并随 `d879b6d8` 重启部署。运行态/HEAD 均为 `d879b6d833431d2fe06b7ce746d95ed4093a7b88`，`4ac0bbc3` 已进入运行态。

**复核方式**：独立重跑 `tools/probe-c8-field-mask.mjs` 与 `tools/probe-c8-object-denial.mjs`（后者补齐合法路径参数 `modelId=local-ontology&version=23.1&from=<真实对象1>&to=<真实对象2>&maxDepth=2`）；补跑 `backend/tests/service-catalog.test.ts`。部署 `d879b6d8` 后再次独立重跑 `probe-c8-field-mask.mjs`（2026-11-26T09:58+08:00），验证 filter oracle 已关闭。证据：`c8-field-mask/result.json`、`c8-object-denial/result.json`、`logs/c8-field-mask-independent-r2.log`、`logs/c8-object-denial-independent-r2.log`、`logs/backend-service-catalog-2f7f9a3b.log`。

### 24.1 字段掩码：PASS

- 服务 `32ce328b-a5ab-4c07-8b77-a0fc8ce153b7` 定义 8 列，包含 `property-poc-material-name`。
- 第二 principal（`data` read、hiddenFields=[`property-poc-material-name`]，`ontology` read）：
  - 未批准 consumer 调用 → **403 `CONSUMER_NOT_APPROVED`**；
  - 创建者注册/批准后 → **200**，返回 7 列，**省略 name**，`property-poc-material-code` 可见，2 行 `values.length=7`，无列/值错位；
  - cleanup：revoke 200、member/role disabled；探针 verdict=true。
- 首轮独立运行第一次未批准调用遇 **503 `DATA_BUSY`**（`select state ... for share` 57014 超时）；重跑得到 403；字段掩码调用两次一致。判断为固定实例并发锁竞争，非掩码缺陷。
- **d879b6d8 独立复跑 filter oracle**：以非输出列 `property-poc-material-safety-stock` 作为过滤条件 → **422 `SERVICE_UNKNOWN_COLUMN`**（“过滤列 … 不在当前可读来源或输出列中。”）；未批准 consumer 仍 403 `CONSUMER_NOT_APPROVED`，批准后 200/2 行/7 列省略 name；cleanup revoke 200、member/role disabled，verdict=true。

### 24.2 对象级拒绝 + 拒绝不泄露存在性：PASS

- 第二成员仅授予 `data:read`，**不授予 `ontology`**。
- 对真实对象 `src_0307ca837e3e77c46d0d4c2a211e62829300bddd11f58f608a41a5f2326928b4` 与不存在对象 `not-a-real-object-*` 均返回 **403 `FORBIDDEN`**，文案同为“当前身份没有此操作的权限。”；
- `sameDenial=true`、`noExistenceLeak=true`；`/semantic-data-api/catalog` 同样 403；
- 独立探针 verdict=true；cleanup member/role disabled。

### 24.3 路径查询：整体拒绝 PASS；部分授权逐点校验未验证

- 使用合法参数 `/semantic-data-api/paths?modelId=local-ontology&version=23.1&from=<真实对象1>&to=<真实对象2>&maxDepth=2`，第二成员无 `ontology` 权限 → **403 `FORBIDDEN`**，文案同上，`pathQuery.status=403`，说明请求已进入授权判定并整体拒绝。
- 但这是**无任何 ontology 权限的整体拒绝**，不是“部分对象/部分关系授权时逐节点校验”的证据；因此“路径逐点校验”仍为 **未验证/PARTIAL 子项**，不能写成已完整覆盖。
- **ACC-023（非输出列过滤预言机）已关闭**：`4ac0bbc3` 在 `d879b6d8` 部署后，`serviceContractColumns` 先把过滤列限制为可见输出列；独立探针用非输出列过滤得到 **422 `SERVICE_UNKNOWN_COLUMN`**，不再返回可推断行归属的 200/0 行。原 `d25a8606…` 原始资产服务上的 filter oracle 结论保留为历史。
- 既有 **ACC-024**（403 不写 invocation 记录，P3）保留。
- **部分授权逐节点校验无法在本轮只读+不改产品数据/共享配置的前提下构造**：需要一条路径上“部分节点可读、部分节点不可读”的成员授权与对应关系数据；现有单管理员/临时第二成员的授权无法在不新增测试对象与路径的情况下形成该场景。因此该项保持 **未验证**，不是已证明缺陷。

### 24.4 代码与测试

- `backend/src/data/service.ts`：`selectVisibleServiceColumns` 在投影前剔除被掩码列；`4ac0bbc3` 增加 `serviceContractColumns`，过滤列只允许可见输出列，已在 `d879b6d8` 运行态生效。
- `backend/src/data/repository.ts`：semantic runtime 标记 `maskedColumns`，契约校验不再误报被掩码列，`evidence.columns` 只列实际输出列；`4ac0bbc3` 已在运行态执行运行前 filter 契约校验。
- `backend/tests/service-catalog.test.ts`：运行态提交 `2f7f9a3b` 下 8/8 pass（含掩码投影用例）；`d879b6d8` 的过滤 422 用例由 lead 的 `data-services.test.ts` 覆盖，本轮未单独重跑该文件（未启用 mutation 环境），以独立探针 422 为准。

### 24.5 判定

- **C8 子项：字段掩码 PASS；对象级拒绝 PASS；拒绝不泄露存在性 PASS；路径查询整体拒绝 PASS；部分授权路径逐点校验未验证。**
- **C8 整体：仍 PARTIAL**（仅剩路径逐点校验；ACC-023 已关闭；ACC-024 P3），不能改 PASS。
- 统计不变：**36 PASS / 17 PARTIAL / 0 BLOCKED / 0 FAIL**，无 blocking finding；总体验收仍 **不通过**。finding **ACC-037** 记录该收窄后的状态，**ACC-023** 标记 PASS/已关闭。
- 我未改产品代码、未提交、未重启、未合并；`4ac0bbc3` 由 lead 提交并随 `d879b6d8` 部署，本轮只做只读复核。
