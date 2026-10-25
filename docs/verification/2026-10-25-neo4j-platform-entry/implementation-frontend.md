# Task 2 — 数据中心与同源语义入口

状态：实现及本任务定向验证完成；控制方唯一索引授权后已提交 `af795612349a6de611ae3e7c782c09c071ea72c8`，父提交为 Task1 `f138bf3c`，恰好包含下列 13 个 owned 路径。真实 GoTrue / PostgreSQL / Neo4j / 官方 dsh 浏览器验收由 Task 3 独立完成；已收到其对象／详情／历史／关系参与者跳转通过反馈，并查看其桌面和手机截图。此报告不把组件替身或 HTTP 契约测试视为真实引擎验收。

## 交付行为

- 正式 `DataCenterPage` 在“数据资产”内提供“文件与接口 / 本体数据”。原 `DataPage`、文件导入、HTTP 来源和数据集工作流保留。“查询与计算”进入本批真实支持的对象／关系查询，显示聚合和路径查询仍待后续扩展。
- 本体数据浏览显示 Neo4j 权威状态、已发布模型和版本、对象／关系切换、类型筛选、每页 10/20/50、真实上下页和总数；每批读取绑定目录的 `dataRevision`。
- 详情只显示服务端投影后的字段，支持历史修订／最新读取；关系显示角色和固定对象修订，参与者点击按固定修订读取。无 JSON 编辑器、Cypher 输入、模型定义编辑、模拟计算或记录 localStorage 缓存。
- `SemanticDataExplorer` 使用 owner + query key + selection guards。服务或身份 generation 变化时旧记录同步隐藏，status/catalog/page/detail effect 取消；迟到响应不能写入新身份数据。页面模型 digest 与所选已发布目录不匹配时拒绝显示。
- 复用 WorkbenchUI Button/Input。紧凑列表、选中态、可滚动工作区和 composer clearance；手机详情替换列表、关闭后恢复列表，避免详情埋在长列表之后。
- dsh 正式服务工厂创建 `createHttpSemanticDataService`，账号 generation 变化时替换服务；正式 DATA 页面传入语义服务与 identity key。
- 宿主注册 `/metaontoos-platform/semantic-data-api` 和 `/metaontoos-platform/ontology-kernel-api`。固定路由、account-only、现有 connection guard、唯一平台 session cookie、宿主私有 Bearer、同源写入、无重定向；拒绝普通及 `X-Metaontoos-` 身份头、forwarded headers、重复／额外／非规范查询与路径。
- 请求命令限 64 KiB、完整响应限 2 MiB。读取超限明确 502。已 dispatch 命令发生断连、timeout 或无法验证完整回执时返回精确 `unknown + operationId + reconciliationRequired`，不自动重试；已知合法后端回执保留原状态与正文。
- 公共 ID 与后端统一使用 JavaScript string.length 1–128（UTF-16 units）；拒绝首尾空白、Cc/Cs、slash/backslash、`%`、单独 `.`／`..`。路径采用 canonical encodeURIComponent，查询采用 canonical URLSearchParams；dataRevision 为无前导零的非负十进制、最多 20 位。

## Owned files

- frontend/packages/workbench/src/services/http-semantic-data-service.ts
- frontend/packages/workbench/src/features/data/SemanticDataExplorer.tsx
- frontend/packages/workbench/src/features/data/semantic-data.css
- frontend/packages/workbench/src/features/data/DataCenterPage.tsx
- frontend/packages/workbench/tests/semantic-component-driver.mjs
- frontend/packages/workbench/tests/semantic-components.test.mjs
- frontend/packages/workbench/tests/semantic-http.test.mjs
- frontend/packages/workbench/tests/semantic-host-consumer.test.mjs
- integrations/dsh-workbench/src/semantic-api-host.mjs
- integrations/dsh-workbench/src/host.mjs
- integrations/dsh-workbench/src/client.tsx
- integrations/dsh-workbench/test/semantic-api-host.test.mjs
- integrations/dsh-workbench/test/data-center-client.test.mjs

共享 `contracts/semantic-data.ts` 由 Task 1 创建；本任务只消费。未修改 backend、配置、harness、依赖或锁文件。未 push／merge，未重启现有运行服务。提交前再次执行 71 项定向测试（71 pass / 0 fail），修正新增测试末尾空行后 staged diff --check 通过；提交后索引为空，仅保留他人未跟踪 `tools/ontology-platform-acceptance/`。

## RED → GREEN evidence

1. 新客户端和代理的初始断言：objects 返回 undefined 与预期 DTO 不符；宿主 501 与预期 200 不符。实现后首轮 7 项绿色。
2. 新组件：Neo4j 文本缺失、正式中心无“本体数据”切换等 5 项失败；实现后 5 项绿色。
3. 正式 dsh DATA wiring：缺少 semantic service 的两项断言失败；接入工厂／页面后生命周期 3 项绿色，包括旧账号迟到请求 AbortError。
4. 已 dispatch 命令断连：503 != 200 unknown 失败；补齐保守 unknown 后 disconnect / timeout / malformed 三种情况均绿色且每次 upstream 只调用一次。
5. X-Metaontoos-Principal 最初 200 != 400；补齐 namespaced identity guard 后绿色。
6. C1 控制字符最初可到达 upstream；同步后端 Cc/Cs 校验后在传输前拒绝。最终按控制方裁决锁定 UTF-16 128 边界，64 emoji 可读、65 emoji 拒绝。
7. 目录与页模型 digest 不同仍显示设备的断言失败；加入目录匹配后拒绝显示。
8. 跨入口回归：从本体数据发起文件导入或 HTTP 数据集创建后，返回资产时仍停留本体模式，两项目录／回执断言失败。`openDataset` 与 `onImported` 明确恢复文件与接口模式后绿色，旧数据集流程同步回归通过。

## Final verification — 2026-10-25

所有下列最终命令 exit 0：

```text
npm run build --prefix frontend
  website + workbench tsc --noEmit passed
  vite production build: 44 modules, success

npm run typecheck --prefix integrations/dsh-workbench
  tsc --noEmit passed

METAONTOOS_PLATFORM_DIR=.local/ontology-task2-build
node scripts/build.mjs --platform --client-only
  HuntianOS client built; snapshot a8b305a5b3bff081a0d791bbbc49b196b983b5586d5f57a4ff24ec78a0862f25, 545 files
```

定向回归命令（repo root）：

```text
node --test frontend/packages/workbench/tests/semantic-http.test.mjs frontend/packages/workbench/tests/semantic-components.test.mjs frontend/packages/workbench/tests/semantic-host-consumer.test.mjs frontend/packages/workbench/tests/http-data-service.test.mjs frontend/packages/workbench/tests/data-page.test.mjs frontend/packages/workbench/tests/data-integration-components.test.mjs integrations/dsh-workbench/test/semantic-api-host.test.mjs integrations/dsh-workbench/test/data-api-host.test.mjs integrations/dsh-workbench/test/data-center-client.test.mjs integrations/dsh-workbench/test/host-account-mode.test.mjs

tests 71
pass 71
fail 0
cancelled 0
skipped 0
```

最后跨入口修复后再次执行上列 71 项测试、frontend/integration typecheck 和独立正式 client build，全部 exit 0；website production build 在此前通过，后续仅改 DataCenterPage 的两处模式恢复，不进入 website bundle。

覆盖新 consumer DTO／模型／ID／revision／完整分页与超限／取消、实际 HTTP upstream → 生产宿主 → 生产客户端、宿主路由与身份与命令 unknown，以及旧文件/API组件和代理回归。HTTP upstream 在契约测试中提供受控 DTO，真实数据库／当前授权／跨进程存储证据属于 Task 3。

## Self-review and limits

- 自审发现共享 `.moo-data-workspace` 桌面样式将 overflow 设为 hidden；新增更具体的 `.moo-data-workspace.moo-semantic` 滚动规则并保留浮动 composer 底部空间。已查看 Task 3 实际官方 UI 截图：`.local/ontology-platform-acceptance/live-2026-10-25T10-27-12-723Z/desktop.png` 与 `phone.png`。桌面列表和历史详情并列；手机打开详情时隐藏列表。Task 3 报告无 document 横向溢出。手机底部存在既有 DSH 个人会话 `BINDING_CONFLICT · HTTP 409` toast 遮挡；保留该独立问题，没有修改语义组件来隐藏它。
- 前端以已发布目录 digest 校验页模型，以选中记录的固定修订读取详情；client 严格拒绝额外 DTO 字段，避免内部配置／身份字段进入浏览数据。
- 命令代理 dispatch 后的连接错误不能证明未写入，unknown 不等于业务成功。未收到可信回执时保留 operationId，后续由操作读取进行核对；无宿主自动重试。
- 本任务不提供维护 UI、聚合、通用路径、正式模型转换、备份、生产部署，也不声称完成全部 G0/G1 门槛。
- 若 Task 3 或整包审查发现可复现缺陷，按限定 Task2 路径修复并重新验证；当前未发现仍未处理的 Task2 代码缺陷。

## Fix round 1 / 5 — two Important P2 findings

复核基线 `af795612`，提交时父提交为 Task3 `f5d765ee`。控制方明确索引授权后已提交 `45fb11d5379cdbda9250d1297449cb3baa8d66a3`，提交后索引为空，保留控制方未跟踪验证文档。本轮只修改以下 4 个原 Task2 路径，无 backend／共享 DTO／Task3 脚本修改：

- frontend/packages/workbench/src/features/data/SemanticDataExplorer.tsx
- frontend/packages/workbench/tests/semantic-components.test.mjs
- integrations/dsh-workbench/src/semantic-api-host.mjs
- integrations/dsh-workbench/test/semantic-api-host.test.mjs

### P2: cross-model history

已核对 kernel 记录的 model 属于各自修订，历史记录不保证与当前所选模型版本相同。原详情守卫把合法历史当作模型错配，属于真实缺陷。

RED 命令：`node --test frontend/packages/workbench/tests/semantic-components.test.mjs`。输出 `tests 10 / pass 8 / fail 2`：最新 supply v2 对象读取 supply v1 历史时，“跨模型历史设备”未显示，实际文本是“详情模型与当前选择不一致”；未发布目录拒绝用例同时要求明确目录验证。

GREEN：详情不再与当前选择模型作强制等同，改为检查其实际 modelId/version/digest 在当前已验证的已发布目录中。页面仍展示历史记录的真实模型，catalog digest、请求 ID/修订、账号 owner、AbortController 和迟到响应守卫保持。新增同模型跨版本、跨 modelId、目录未发布模型拒绝、旧账号跨模型历史迟到结果不可见的用例。组件最终 `tests 11 / pass 11 / fail 0`。

### P2: command receipt request consistency

核对 backend `CommandResult` discriminated union 和 kernel receipt：committed 的实体标识来自各 kind payload，revision 必须为请求 expectedRevision+1。原代理只解析 JSON，确实会放行 `{}` 或其他操作的 committed，属于真实缺陷。

RED 命令：`node --test integrations/dsh-workbench/test/semantic-api-host.test.mjs`。输出 `tests 9 / pass 8 / fail 1`，真实 HTTP upstream 返回 `{}` 被作为 200 `{}` 传递，预期为原 `requested-op` 的 unknown。

GREEN：新增严格 CommandResult shape/discriminant 校验，所有成功回执的 operationId 必须与原请求一致；unknown 必须 reconciliationRequired=true；rejected/conflict 必须具有 code，conflict 的可选 actualRevision 为非负安全整数。committed 进一步验证 receipt.kind、payload 对应 entityId、以及安全整数 revision=expectedRevision+1。无法确认的 dispatched 2xx 统一成为原 operationId 的 unknown，未重试。合法四种命令回执、rejected/conflict/unknown 业务结果保持；明确 401/403/409/422/503 JSON HTTP 错误保持原状态和正文。

真实 HTTP 用例覆盖空对象/null/数组、错误 operationId、kind、实体、修订、缺失字段、不合法 reconciliation、非法 conflict 修订和附加字段，共 17 种不可信 2xx；每次仅一条 upstream 请求。宿主最终 `tests 9 / pass 9 / fail 0`。

### Fix round final verification

重复执行上文完整定向回归命令，结果：

```text
tests 76
pass 76
fail 0
cancelled 0
skipped 0
```

同轮 `npm run build --prefix frontend`（含 website/workbench typecheck，Vite 44 modules）、`npm run typecheck --prefix integrations/dsh-workbench`、`METAONTOOS_PLATFORM_DIR=.local/ontology-task2-build node scripts/build.mjs --platform --client-only` 全部 exit 0；正式 client 仍验证原 545-file snapshot `a8b305a5b3bff081a0d791bbbc49b196b983b5586d5f57a4ff24ec78a0862f25`。owned `git diff --check` 无 whitespace 错误。没有修改预览服务，真实 UI 刷新由 Task3 跟进。

限制说明：本轮已收到控制方更新，先前手机的个人会话绑定 toast 经标准新会话操作自然解除；本轮没有用语义 UI 隐藏该提示。历史出版验证采用当前已验证目录；若目录中不存在详情实际模型，则要求重新读取，不回退猜测为当前模型。
