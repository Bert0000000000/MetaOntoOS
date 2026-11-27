STATUS: DONE

# Addendum 14 — C8 字段掩码 / 对象拒绝 / 路径检查独立复签

- 时间：2026-11-26T09:58+08:00
- 运行态：`d879b6d833431d2fe06b7ce746d95ed4093a7b88`（currentRevision = runningRevision；3103/3104 healthy）
- 触发 commit：`2f7f9a3b fix(data): mask hidden service columns before projection`；`4ac0bbc3 fix(data): restrict service filters to visible output columns` 随 `d879b6d8` 部署。
- 验收范围：C8 “服务字段掩码/对象拒绝/路径检查/不泄露存在性”；字段掩码与对象拒绝子项 PASS，C8 整体仍因“部分授权路径逐节点校验”未构造而保持 PARTIAL。
- 写入范围：仅本目录及 `acceptance/` 下报告/覆盖/问题清单。

## 结论

| 子项 | 判定 | 依据 |
| --- | --- | --- |
| C8 字段掩码 | **PASS** | 第二身份 hiddenFields=[`property-poc-material-name`]；未批准 consumer 403 `CONSUMER_NOT_APPROVED`；批准后调用 200，返回 7 列省略 name、code 可见、2 行 values 长度均为 7 |
| C8 对象级拒绝/存在性不泄露 | **PASS** | 真实对象与不存在对象均 403 `FORBIDDEN`，同文案；catalog 同样 403；`sameDenial=true`、`noExistenceLeak=true` |
| C8 路径查询 | **PASS（整体拒绝）** | 合法参数 `/semantic-data-api/paths?...` 在无 ontology 权限时 403 `FORBIDDEN`，请求已进入授权判定 |
| C8 部分授权逐节点校验 | **UNVERIFIED** | 本轮只读、不改产品数据/共享配置，无法构造“路径上部分节点可读、部分不可读”的成员授权场景；不是已证明缺陷 |
| **C8 整体** | **PARTIAL** | 仅剩逐节点校验未验证；ACC-023 已关闭，ACC-024 P3 保留 |
| 53 项统计 | **36 PASS / 17 PARTIAL / 0 BLOCKED / 0 FAIL** | 无 blocking finding；总体验收仍不通过 |

## 独立证据

- `c8-field-mask/result.json`：d879b6d8 独立重跑（2026-11-26T01:58Z）verdict=true；服务 `32ce328b-a5ab-4c07-8b77-a0fc8ce153b7`；unapproved 403、masked true、beforeMasked true、codeVisible true、rowsPresent true；**filterOracle 非输出列 `property-poc-material-safety-stock` → 422 `SERVICE_UNKNOWN_COLUMN`**；cleanup revoke 200/member disabled/role disabled。
- `c8-field-mask/acc023-d879.log`：本次 ACC-023 复验命令与结果摘要。
- `logs/c8-field-mask-independent-r2.log`：2f7f9a3b 下独立输出；`logs/c8-field-mask-independent.log`：首轮 503 `DATA_BUSY`（57014）后重跑 403。
- `c8-object-denial/result.json` + `logs/c8-object-denial-independent-r2.log`：真实/假对象 403 同文案，catalog 403，合法路径参数整体 403；sameDenial/noExistenceLeak=true。
- 服务定义证据：`addendum-06-f3/result.json` 中该服务 columns 为 8 列，包含 `property-poc-material-name`。
- 代码：`backend/src/data/service.ts` `selectVisibleServiceColumns`/`serviceContractColumns`；`backend/src/data/repository.ts` semantic `maskedColumns`、契约校验豁免被掩码列、evidence.columns 仅实际输出列；`4ac0bbc3` 已在 d879b6d8 运行态生效。
- 测试：`logs/backend-service-catalog-2f7f9a3b.log` → 8 tests/8 pass/0 fail；`4ac0bbc3` 的过滤 422 用例由 lead 的 `data-services.test.ts` 覆盖，本轮以独立探针 422 为准。

## 边界

- 只验证了 1 个 semantic 数据服务、1 个隐藏字段、1 个第二 principal；未覆盖多字段/多服务组合。
- 部分授权路径逐节点校验无法在“只读 + 不改产品数据/共享配置”的边界内构造：需要新增一条部分节点可读的关系路径和对应成员授权；因此保持 UNVERIFIED，不写成通过。
- 临时 role/member 已 disabled、consumer 已 revoke；账号记录保留为 disabled，未做物理删除。
- 我未改产品代码、未提交、未重启、未合并。

## 产物

- `section-24.md`（`report.md` 的 §24）
- `result.json`（探针结果）
- `acc023-d879.log`（本次复验日志）
- `logs/`（历史独立运行与测试日志，位于 `acceptance/logs/`）
