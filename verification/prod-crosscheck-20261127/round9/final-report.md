# Round 9 — 全功能深测与修复

- 基线：`ede4f620577fc49d63c5dbf627998a546e6e8e54`
- 环境：本地 3103/3104；生产未触碰（`/auth/session` 仍 401）
- 三路独立 agent：`verify9-data`、`verify9-core`、`verify9-ui`

## 结果

| 路线 | 检查 | 通过 | 失败 | 阻塞 | P0 | P1 | P2 | P3 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 数据中心 API | 184 | 181 | 3 | 0 | 0 | 0 | 1 | 1 |
| 本体/应用/共享/AI | 145 | 143 | 0 | 2 | 0 | 0 | 0 | 3 |
| 浏览器 UI | 27 | 26 | 1 | 0 | 0 | 0 | 0 | 1 |

UI 唯一失败是运行版本标签停留在 `1299f5da`，源码为 `ede4f620`；不是功能缺陷。重启后标签已更新。

## 已修

- **DATA9-F01（P2）**：无 body 的 DELETE 被宿主同源守卫拒绝。`data-api-host.mjs` 对 DELETE 允许缺少 `Origin`（仍拒绝跨站/错误 Origin），并为所有非 GET/HEAD 上游请求补 `Origin`。实测 `DELETE /metaontoos-platform/data-api/columnar/49f8dee2...` → 200 `{deleted:true}`；Data API host 测试 41/41。
- **DATA9-F02（P3）**：`sourceKind=compute-result` 加入宿主白名单，实测 200。
- **CORE9-F01（P3）**：`/shared-api/history` 增加 `limit` 1–500 查询白名单，实测 200；`limit=0` 400。
- **CORE9-F02（P3）**：`evaluateAccess` 非法金额分支补 `access:false`，`shared-domain` 9/9。
- **CORE9-F03（P3，观察项）**：品牌 SVG 的 `aria-label/title` 为 `HuntianOS icon`，属种子品牌资源命名；不影响页面功能，登记待产品确认。

## 证据

- `agent-data9.json/.md`、`evidence-data9/`
- `agent-core9.json/.md`、`evidence-core9/`
- `agent-ui9.json/.md`、`screens-ui9/`
- 质量门禁 28/28；数据/共享/领域测试见 `docs/development/2026-11-30-round9-deep-verification.md`

## 未覆盖边界

真实 HTTP/PG 数据源检查、调度/回填/质量复检、映射 check/apply 活体执行、指标查询（本地 0 定义）、服务不可逆退役、生产写路径。以上不构成本地功能失败，但生产就绪仍需 #83/#91/#94 闭环。
