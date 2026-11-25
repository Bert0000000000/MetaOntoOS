# 识别面板与引擎诊断加固

- 日期：2026-11-25
- 范围：交叉验证 A/B 提出的 P2 项与引擎失败可定位性（三个互不重叠的并行改动）
- 关联：`docs/development/2026-11-25-recognition-review-resilience.md`（失败保留候选）、
  `docs/development/2026-11-25-recognition-inference-dsh-0.2.3.md`（三层修复）

## 1 面板：任务列表失败可见、可重试

- 之前 `service.list()` 失败被 `.then(setTasks, ()=>setTasks([]))` 吞掉，界面只显示
  「暂无可审核的识别任务。」，用户无法区分“没有任务”和“读取失败”。
- 现在失败会记录可读原因，侧栏以 `role="alert"` 提示并提供「重试读取任务列表」；
  自身 unmount/effect 产生的 `AbortError` 静默忽略，真正的空列表仍显示原文案。
- 关键判断抽成同文件纯函数 `isAbortFailure` / `listLoadError`，便于单测。

## 2 面板：首屏可见候选数、失败结果标注来源

- 任务标题行新增「候选 N 个待审核」标签（`data-testid="recognition-candidate-count"`），
  不用滚动到面板下部就能知道是否有结果。
- `status==='failed'` 且仍有候选时，在「识别任务状态」区显示
  「候选来自最近一次成功的分析（模型修订 N），不是本次失败运行的产出；仍可继续审核与采纳。」
  （`data-testid="recognition-failed-run-candidates"`），与后端“失败保留上一可用候选”的语义对齐。

## 3 引擎结果校验：失败可定位，不泄露模型原文

- `backend/src/recognition/engine-adapter.ts` 的 `fail()` 改为 `fail(where?:string)`，
  20 余处校验点传入结构定位（如 `classes[0].properties[1].dataType`、
  `relations[0].joins[1].targetProperty`、`mappings[1].classId`）。
- 错误码仍为 `ENGINE_RESULT_INVALID`，HTTP 仍 422，`DomainError` 与 API 序列化 `{code,message}` 未变；
  带定位时文案为「逆向发现结果含无效引用或缺少可核对来源（{where}），请核对原始表格后重试。」，
  不带定位时与旧文案逐字一致。
- 定位只拼阶段/下标/字段路径，不插值引擎返回内容；`validateDiscovery()` 同样带 `definition.*` 定位，
  并把非对象 `definition` 从 TypeError 改为可读失败。
- 新增 `backend/tests/recognition-engine-adapter-diagnostics.test.ts`：8 个用例覆盖各校验分支，
  并断言注入的 `SECRET_*` 值不会出现在错误信息里。

## 4 兼容层的真实运行时回归

- 新增 `integrations/dsh-workbench/test/connection-compat-runtime.test.mjs`：进程内启动真实
  dsh 0.2.3 的 `WebServer` + 官方 `Connection`，安装 `installConnectionCompatibility` 后注册
  GET/POST 两条路由，锁住三件事：
  1) 无凭据得到 webserver 原生 401（`cache-control: no-store`，纯文本 `unauthorized`），不是空 400；
  2) 有凭据进入 handler，`connection.requestRejection(req)` 返回 `undefined`，handler 收到 peer；
  3) POST 返回 200 JSON，而不是异常被 `dispatch().catch` 吞成的空 400。
- 该测试使用 `.local` 下真实的 0.2.3 模块（不是仓库 `node_modules` 里残留的 0.2.1），
  端口用 0 随机分配，不依赖本机 3103/3104；若运行时版本不符会 skip 并给出原因。

## 证据

- `node --test frontend/packages/workbench/tests/*.test.mjs` → 719 pass / 0 fail；`npm run typecheck --prefix frontend` 0 error。
- `npm run typecheck --prefix backend` 0 error；`recognition-engine-adapter`(10) + `-diagnostics`(8) +
  `recognition-analysis-recovery`(1) → 19 pass / 0 fail。
- `node --test integrations/dsh-workbench/test/connection-compat*.test.mjs test/employee-team-adapter.test.mjs`
  → 19 pass / 0 fail；`npm run typecheck --prefix integrations/dsh-workbench` 0 error。

## 边界

- 面板未做浏览器视觉验收（本地实例重建后另跑）；错误提示沿用既有样式，未加 CSS。
- 引擎定位是半结构化英文路径，面向支持排查；用户侧仍以中文文案为主。
- 任务删除/归档（P2-3）未做，属于产品决策；本次未引入。
