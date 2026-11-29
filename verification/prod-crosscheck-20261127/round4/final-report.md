# MetaOntoOS 第二轮全功能验证与修复报告

- 日期：2026-11-30
- 范围：本地固定实例 `http://127.0.0.1:3103`（revision `0fbdaf69f455e48c19239d37bf51dcc15db4dbef`），腾讯云生产环境 `https://192.144.136.178` 只读复核
- 方法：3 个独立测试 agent 并行（API、浏览器 UI、跨中心链路），结果合并；测试产物在 `verification/prod-crosscheck-20261127/round4/`

## 1. 结论

**本地全功能链路已达到可复测、可回归的状态；腾讯云生产侧仍不能判定“所有功能可用”。**

- 本地：API 主矩阵 105/122 通过，UI 35/50 通过，跨中心 35/53 通过；round4 复测中 UI-03/04/06 与 F04 深链 4 项全部通过。已修复的 P0/P1 均完成代码修复、单测/集成测试和本地重启验证。
- 生产：匿名面、版本、数据目录只读可用；登录后仍缺少 active 本体 head（#83），且生产管理员登录 401（#91）。这两项不是代码层可在本地闭环的缺陷，**生产写路径和五中心完整业务无法验收**。
- 因此本报告不把“本地通过”写成“生产全部可用”；生产必须先在合法会话下恢复 active 本体，再复跑写路径矩阵。

## 2. 三路测试结果

| 测试面 | 用例/状态 | 通过 | 失败 | 阻塞 | P0 | P1 | 产物 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| API/契约/安全 | 122 | 105 | 3 | 14 | 0 | 0 | `round4/agent-api.json` |
| 浏览器 UI | 50 | 35 | 7 | 8 | 0 | 4 | `round4/agent-ui.json` |
| 跨中心链路 | 53 | 35 | 12 | 6 | 0 | 5 | `round4/agent-cross.json` |

### 2.1 已实测通过的关键业务闭环

- CSV 导入 3 行 → 技术映射 check/apply → 语义对象 3 条。
- 对象草稿发布 rev7 → 回滚 rev6；单对象发布不再整模型替换。
- 数据服务 create/publish/审批/调用：返回 3 行、同 requestId 幂等、配额耗尽 429、retire 410。
- 应用提案 confirm → execute succeeded → compensate；共享策略关闭后 capability/create 被阻断，随后恢复 active revision 366。
- 知识 ingest 2 chunks → search 1 → combined 3；知识子串检索 6 条。
- 共享配置 brand/dsh 功能开关读写、16 路认证并发、4 MiB 模型保存、上传 413 边界。
- 深链 `/workbench/ontology/model`、`/workbench/data/catalog`：303 → `/workbench`，正常进入工作台，不再显示聊天壳。

## 3. 本轮修复

| 编号 | 修复 | 验证 |
| --- | --- | --- |
| #84 | decimal 聚合按整数位数动态分配精度，避免全量 avg 溢出 | 单测 7/7；真实全量 avg 未复测；空集 avg 仍为 `0`，issue 未关闭 |
| #85 | 语义服务分页：深页走 kernel.page、过滤越界明确 422、前缀不完整标记 truncated | 10/10；>1000 行过滤命中仍不可达，issue 保留 |
| #86 | 单对象发布合并到 active 模型，不再整模型 scope 校验失败 | 7/7 + 10/10；真实 partner 发布 rev6→7；5 个 head-only source 正确拒绝 |
| #87 | 应用列表不再逐条 gate 整页 409，返回 eligibility/refreshRequired | 应用域/HTTP 测试通过 |
| #88 | 认证读路径去 `FOR UPDATE`、刷新单飞、admit 单 session `FOR SHARE` | 16 并发、8 并发刷新、撤销/过期用例 28/28 |
| #89 | 40001/40P01/57014 不再持久化为 failed receipt | 应用失败分类测试通过 |
| #90 | 匿名 `/auth/config` 仅在 bootstrapRequired=true 返回 bootstrapEmail | 后端 + 网关测试通过；本地 config 200 无邮箱 |
| #92 | 禁用 inspector/通知、401 跳登录、GET logout、SPA 深链、侧栏菜单、目录提示 | UI-03/04/06、F04 复测通过 |
| #93 | 14 项契约：415/404/422/409、错误中文化、HSTS、版本头等 | 后端 23/23 + 36/36、网关 114/114 |
| #95 | published 读只认 active，不回退 head 草稿 | 真实 partner 3 行、离线测试 5 项 |
| #96 | 对象级发布合并 owned projection | 真实发布夹具、负向测试通过 |
| #97 | saveModel 4 MiB、其他命令 256 KiB，后端/宿主/前端三层一致 | 294 KB/312 KB 保存 200、4 MiB+1 413 |

补充修复：`personal-runtime-gateway` 的 `/dsh-runtime`、`/dsh-version` 不再要求浏览器账号头；`/workbench/*` 深链 303 到 `/workbench`；`mapping/coverage` 返回 `{items}`；知识检索文本允许换行/制表符；`SharedController` 兼容测试的 `x-operator-id`；429 响应补 `Retry-After`（认证、配额、解析繁忙）。

## 4. 仍未关闭

1. **#83 生产无 active 本体**（P0/P1）：内核只有 `verify502_qitao/1`，`workspaceActive:false`；工作区 `cloud-platform` 无 active head。需生产合法会话下恢复，未执行。
2. **#91 生产管理员登录 401**（P1）：本地同账号同密码 200，生产 401；`bootstrapRequired:false`、initialize 401。没有合法会话，不能执行生产验证/写操作；未猜密码。
3. **F02 已发布应用 `APPLICATION_APP_STALE`**：对象发布后应用 pin 的 digest 与当前模型不一致；属于发布状态问题，需刷新/重新发布应用，不是本轮代码回归。
4. **F05 partner published 1.0 history 422 `STATE_IDENTITY_DUPLICATE`**：特定历史版本的数据/身份重复；需要单独数据修复，未改生产/本地 active。
5. **F07 partner 语义投影 0 vs published 1.1 3 行**：workspaceActive 为 snapshot-5，published 为 1.1/snapshot-6；两个模型不同，不是读取失败；需要激活/发布流程统一口径。
6. **F08 安全头**：本地登录页已有 XFO/CSP，HSTS 只在生产 HTTPS 控制器配置；跨中心测试未覆盖生产。
7. **P3**：logout 415/405 无 Allow、冲突 200+state、幂等重放旧快照、空集 avg `0`、历史对象查询接受伪造 `x-metaontoos-account-match`。
8. **#85 >1000 行过滤**：当前明确拒绝/标记不完整，未实现“过滤后深页命中”。

## 5. 质量门禁与证据

- `npm run typecheck --prefix backend`、`frontend/packages/workbench`、`integrations/dsh-workbench`：0 error。
- workbench 758/758；gateway 36/36；account-api 6/6；后端目标 54/55（唯一失败为缺少 `METAONTOOS_ACCEPTANCE_MUTATIONS=true` 的夹具断言，设置后通过）。
- 全量 `npm test --prefix backend`：573/602，通过率受 18 个需要验收数据库/环境变量的用例影响；其中 2 个真实回归（shared 身份头、accounts barrier）已修。
- `node scripts/quality-gate.mjs`：**28/28 PASS**。
- 生产只读复核仍以 `report.md`、`findings.json`、`production-session/read-matrix.json` 为准；本报告不覆盖生产写路径。

## 6. 产物索引

- API：`round4/agent-api.json`、`round4/agent-api.md`、`round4/evidence-api/`
- UI：`round4/agent-ui.json`、`round4/agent-ui.md`、`round4/screens-ui/`
- 跨中心：`round4/agent-cross.json`、`round4/agent-cross.md`、`round4/evidence-cross4/`
- 复测：`round4/agent-ui-retest*.json/.md`、`round4/agent-cross-retest.json`、`round4/screens-ui-retest*/`
- 历史：`report.md`、`fix-plan.md`、`findings.json`
