# 2026-11-30 Round 9 深测与修复记录

## 范围

三个独立 agent 对本地 `ede4f620` 做深度复测：数据中心 API、 本体/应用/共享/AI 核心域、浏览器全 tab。生产未触碰。

## 结果

- `verify9-data`：184 项，181 通过 / 3 失败；P2 1、P3 1。
- `verify9-core`：145 项，143 通过 / 0 失败 / 2 阻塞；P3 3。
- `verify9-ui`：27 项，26 通过 / 1 失败（运行版本标签落后于 HEAD，重启后应消失）。

## 修复

1. **DATA9-F01（P2）**：无 body 的 DELETE 经宿主被同源守卫拒绝。`data-api-host.mjs` 允许 DELETE 缺少 `Origin`（仍拒绝跨站/错误 Origin），并给所有非 GET/HEAD 上游请求补 `Origin`。实测 `DELETE .../columnar/{id}` 200，`deleted:true`。
2. **DATA9-F02（P3）**：宿主 `sourceKind` 白名单加入 `compute-result`，实测 200。
3. **CORE9-F01（P3）**：`/shared-api/history` 增加 `limit` 1–500 查询白名单，实测 200；非法值 400。
4. **CORE9-F02（P3）**：`evaluateAccess` 非法金额 deny 分支补 `access:false`，单元测试覆盖。
5. **CORE9-F03（P3）**：品牌 SVG 的 `aria-label/title` 为种子数据，登记为观察项，不改代码。

## 验证

- `node --test integrations/dsh-workbench/test/data-api-host.test.mjs`：41/41。
- `node --test integrations/dsh-workbench/test/shared-api-host.test.mjs`：3/3。
- `npx tsx --test backend/tests/shared-domain.test.ts`：9/9。
- 质量门禁：待本轮提交前复跑。
