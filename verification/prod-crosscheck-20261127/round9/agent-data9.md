# round9 · 数据中心 API 独立验收（verify9-data）

- 时间：2026-11-30T06:08:22Z → 2026-11-30T06:31Z（本地）
- 仓库：`D:\Hermes\Workspace\10_Projects\MetaPlatform-Ontology`；HEAD `ede4f620`
- 网关 `http://127.0.0.1:3103`，后端直连 `http://127.0.0.1:3104`，账号 `0c70afbb-ec57-4b6e-ae1a-ad77a12aec4e`（principal `local-operator`）
- 运行版本：`dev:status` currentRevision=`ede4f620`，runningRevision=`1299f5daba58bef1c96d07677c226d1ed94f126e`。`git diff --stat 1299f5da ede4f620` 共 112 文件、75457 行插入、1 行删除，全部位于 `verification/round8/` 截图与报告，**后端/前端源码与 HEAD 一致**。按只读纪律未重启实例。
- 结论：**184 项检查，181 通过，3 失败，2 条真实缺陷（P2×1、P3×1）**，无 P0/P1。所有失败均已用「直连后端 + 代码归因」复现定位到宿主层。

## 1 方法

1. 先枚举真实契约：宿主白名单 `integrations/dsh-workbench/src/*-host.mjs` → 后端 `@Controller` 路由 → 前端 `contracts/data.ts` → 后端 `domain.ts` 查询/边界校验 → 服务实现（幂等、配额、守卫）。**未凭猜测 URL 判定 bug**。
2. 每类请求记录 method / path（网关与后端两段）/ status / 关键响应摘要；响应体按需落盘到 `evidence-data9/`。
3. 期望值一律先读实现再断言：同源要求、`page/pageSize`（`limit` 不被接受）、修订号必填、幂等 requestId、配额窗口 60 分钟、`staleAfterHours` 仅约束上限等。
4. 只做可逆本地操作：唯一写入为一次计算执行（requestId `r9-data-1796019487233-compute-1`）与两个消费方注册/撤销；未新建外部连接、未发布、未改 active 模型、未触碰生产。

## 2 汇总

| 指标 | 值 |
| --- | --- |
| checks | 184 |
| pass | 181 |
| fail | 3 |
| blocked | 0（另有 3 个能力域因只读约束标注未覆盖，见 §5） |
| P0 / P1 / P2 / P3 | 0 / 0 / 1 / 1 |

分轮：probe-04 128/128（复核后）、probe-05 38/41、probe-07 15/15（直连归因实验）。probe-03 的 35 条 flag 与 probe-06 的 7 条 flag 经复核**全部为测试期望错误或契约未定义**，不计入结论（见 §4）。

## 3 缺陷

### DATA9-F01（P2）无 body 的非 GET 不转发 Origin → 所有 DELETE 经工作台 403

- method/path：`DELETE /metaontoos-platform/data-api/columnar/{id}`；同类 `DELETE /data-api/compute/definitions/{id}`、`DELETE /data-api/records/{typeId}/{objectId}`
- 实测：403 `FORBIDDEN`「仅允许当前平台的同源操作。」（Y06/Y07/Y08），业务层未执行
- 期望：未知 id → 404 `COLUMNAR_NOT_FOUND` / `COMPUTE_DEFINITION_NOT_FOUND`；已知对象 → 200
- 直连后端归因（Host 令牌 + cookie）：
  - 带 `Origin: http://127.0.0.1:3103` → 404 `COLUMNAR_NOT_FOUND`（Z01，端点与业务正常）
  - 不带 Origin → 403（Z02）；POST 同理 403/404 对照（Z03/Z04）；GET 无需 Origin → 200（Z05）
- 代码归因：
  - `integrations/dsh-workbench/src/data-api-host.mjs:391` 仅在 `body!==undefined` 时附加 `Origin`；DELETE 无 body（前端 `frontend/packages/workbench/src/services/http-data-service.ts:778-782`、`:815-819`）
  - `backend/src/app.ts:459` 对所有非 GET 要求 `request.headers.origin===webOrigin`
- 影响：工作台「删除计算定义」「删除列式快照」「删除平台记录」三个入口 100% 失败，且无绕过路径（不能直连 3104）
- 证据：`evidence-data9/07-probe-results.json#Y06,Y07,Y08,Y09,Z01-Z04,Z06`、`07-raw-bodies.json`、`03`/`05` 中的同族 flag
- 建议：宿主对非 GET 一律附加 Origin（或后端仅在 Origin 存在时校验），并补宿主 DELETE 契约测试

### DATA9-F02（P3）宿主白名单拒绝 `sourceKind=compute-result`

- method/path：`GET /metaontoos-platform/data-api/columnar?sourceKind=compute-result`
- 实测：400「查询参数无效。」（Y04）；`sourceKind=asset` → 200（Y05）
- 期望：200。契约 `contracts/data.ts:94` `DataColumnarSourceKind` 含 `compute-result`，后端 `backend/src/data/columnar.ts:17` 支持；直连后端 200（Z05）
- 代码归因：`integrations/dsh-workbench/src/data-api-host.mjs:246-250` 仅放行 `asset/dataset/mapping-result`
- 影响：当前 UI 全量拉取后前端过滤（`DataColumnarPanel.tsx:23`），故仅影响直接调用网关 API 的消费方；若改服务端过滤会立即暴露
- 建议：宿主枚举与契约/后端对齐并补测试

## 4 校准记录（不计入缺陷）

| 项 | 首轮判定 | 复核结论 |
| --- | --- | --- |
| 非 GET 全部 403（probe-03/05） | 疑似契约缺失 | 其中 DELETE 为真实缺陷 F01；POST/PUT 因带 body 已自动带 Origin，属校准时漏发 Origin |
| `staleAfterHours=1` 200（G16b） | 疑似越界未拒 | `domain.ts integer()` 仅约束上限 720，24 是默认值；1 合法，721→422（V01） |
| columnar verify 形状（C08） | 字段不符 | 契约字段即 `{match,storedSha,recomputedSha,rowCount,checkedAt}`，通过 |
| coverage 逗号 400（V07/Y02） | 疑似参数 bug | 宿主要求规范编码；UI 用 `encodeURIComponent`（`http-data-mapping-service.ts:108`），规范化后 200（Y01）。契约未定义编码形式，列为互通性观察 |
| 未知 id 的 cancel/PUT（V14/V29） | 预期 404 | 端点要求 `{revision}`；补 revision 后 404（W03/W04） |
| invocations `pageSize=4`（V36） | 预期 422 | 后端未设 50 下限，1..100 合法 |
| 未暴露路由（`/sources`、`/metadata-changes/log/:id`、`GET /columnar/:id`） | 疑似缺失 | 宿主白名单与控制器均未定义（404/405），属契约边界 |

## 5 覆盖与未执行项

覆盖（详见 JSON `coverage[]`）：连接器能力与来源列表、数据集列表/详情/行/分区/回填/质量/SLO、运行列表/详情/证据/取消边界、调度与派发、事件导出与重放边界、映射 context/coverage/runs/run 详情/checks 校验/apply 404、治理快照与新鲜度、待处理运行证据、元数据变更提案/log/projects、计算定义列表/详情/创建校验、计算执行与幂等重放、列式快照 verify/query、服务列表/详情/消费方/调用/配额/撤销/退役幂等、通知与平台记录读路径、鉴权与同源边界（X01–X06）。

因只读约束未执行（已标注，不构成失败）：

- 真实 HTTP/PG 外部检查与读取（不新建外部连接、不发起外网）
- 同步/回填/质量复检创建（会写运行与事实数据）
- 映射 check/apply 活体执行（会写映射运行并可能写内核对象）
- 指标查询（本地指标定义为 0，仅覆盖 404/422）
- 服务退役的不可逆路径（仅验证已退役幂等 200）
- 通知 read-all/read/dismiss（会改写未读状态）

## 6 残留本地状态

- 计算运行 `8aa1081a-db7b-47eb-ac39-eb6684158421`（requestId `r9-data-1796019487233-compute-1`，succeeded，3 行；`DELETE` 端点受 F01 影响，暂无法删除，属可接受的本地验收证据）
- 消费方 `r9-data-1796019487233-life`、`r9-data-1796019487233-quota` 均已 `revoked`
- 未创建数据集/来源/服务/映射运行；未修改任何代码或配置

## 7 产物

- `verification/prod-crosscheck-20261127/round9/agent-data9.json`
- `verification/prod-crosscheck-20261127/round9/agent-data9.md`
- `verification/prod-crosscheck-20261127/round9/data9-lib.mjs`、`probe-data9-0{1..7}.mjs`、`reports-data9.mjs`
- `verification/prod-crosscheck-20261127/round9/evidence-data9/`：`01-lists.json`、`02-shapes.json`、`03-probe-results.json`、`03-raw-bodies.json`、`04-probe-results.json`、`04-raw-bodies.json`、`05-probe-results.json`、`05-raw-bodies.json`、`06-probe-results.json`、`06-raw-bodies.json`、`07-probe-results.json`、`07-raw-bodies.json`

证据不含密码、Cookie、宿主令牌；后端令牌仅从私有运行配置读取且未落盘。
