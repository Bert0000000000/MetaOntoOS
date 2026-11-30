# Round 10 — 修复后回归报告

日期：2026-11-30
源码 HEAD：`6da0c0a2d572ad1fc9097828380431b8b9d2a6e6`
本地：3103 workbench / 3104 API，dev-login 会话，只读验收。

## 1. 修复项

| 项 | 结果 |
| --- | --- |
| #107 无 Origin DELETE 经工作台 403 | 修复：宿主允许 DELETE 缺 Origin，仍拒绝跨站/错误 Origin，并为所有非 GET/HEAD 上游请求补 Origin |
| #108 `sourceKind=compute-result` 400 | 修复：宿主白名单加入 `compute-result` |
| #109 shared history limit / evaluate access | 修复：`/history` 仅允许 `limit=1..500`；非法金额 deny 时 `access:false` |
| DATA9-F01 账号 5xx 折叠 404 | 修复：dev-session 上游 5xx → 503，其余保持 404 |

提交：`fd575641 fix: close round9 data and shared contract gaps`；`6da0c0a2 fix(host): map account outages and record round10 verification`。
GitHub：#107 / #108 / #109 / #110 已关闭。

## 2. 三路并行回归

| Agent | 检查 | 通过 | 失败 | 阻塞 | P0 | P1 | P2 | P3 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| data10 | 86 | 82 | 0 | 4 | 0 | 0 | 0 | 3 |
| core10 | 108 | 108 | 0 | 0 | 0 | 0 | 1 | 8 |
| ui10-rerun | 16 | 12 | 3 | 1 | 0 | 2 | 0 | 2 |

- #107：新建真实快照 `9778744c…`，无 Origin DELETE → `200 {"deleted":true}`；重复删 → 404 `COLUMNAR_NOT_FOUND`；跨源 → 403。
- #108：`GET columnar?sourceKind=compute-result` → 200；非法值 → 400。
- #109：`history?limit=5` → 200，`limit=0/abc/501/重复` → 400；`evaluate amount:-1` → 200 `deny/access:false`。
- 数据面 86 项中 4 blocked 为指标定义缺失、平台记录无安全写入目标等边界；无失败。
- 核心面 108/108 通过，27 并发读全 200，鉴权负向全拒绝。

## 3. UI 结果说明

ui10 rerun 在三路并发期间运行，多个页面出现瞬时 **503**（`PERSONAL_RUNTIME_UNAVAILABLE` / 宿主 `/api/*` 503），数据目录停在“正在读取数据目录…”。这些请求在同一时段的数据/核心探针中也出现，随后单请求立即恢复，**不是产品逻辑失败**。

未受 503 影响的检查：平台首页 HOME、AI/APP/SHARED 深链、应用底部 composer clearance（24px）。
未能有效验证：数据目录分页/底部（页面被 503 卡在加载态）、ONTO 深链（首跳 503）、运行版本标签（进程启动早于 `6da0c0a2` 提交，元数据陈旧）。

## 4. 剩余观察（不计功能缺陷）

- 无状态码 `fetch failed` 在 10 分钟窗口出现 5 次，之后 110+ 次调用 0 异常；与三路并发/重启窗口重合，未稳定复现。
- 内核全量模型列表冷缓存 4–11s，热态 0.45–1.2s；15s 宿主超时可能放大瞬时断链。
- 删除已删快照返回 404 而非幂等 200：当前语义明确，需产品确认是否改为幂等。
- `dsh-version` 是 DSH 包版本检查，不含 git commit；运行版本以 `dev:status`/实例元数据为准。
- `evaluate {}` 返回 200 deny 而非 422：失败关闭，但契约严格度低于其他写/查询路径。

## 5. 结论

本地 #107/#108/#109 与账号错误映射已修复并通过定向回归；核心面 108/108、数据面 0 fail。UI 的 503 属并发/瞬时运行时不可用，需在单路稳定环境复跑后才能计入产品结论。

生产仍：#83 无 active 本体、#91 管理员登录 401、#94 写路径未验收；CI #105 仍账户计费 0-step。生产未部署、未写入。

## 6. 重启后补充

- 本地已重启到 `6da0c0a2`；`D:/Hermes/Runtime/MetaOntoOS/development/instance.json` 的 revision 为 `6da0c0a2d572ad1fc9097828380431b8b9d2a6e6`。
- 此前 UI 的 U10-80“运行记录标签 ede4f620”是重启前 receipt 滞后；重启后实例元数据已与 HEAD 一致。
- 生产仍 401，未部署、未写入。
