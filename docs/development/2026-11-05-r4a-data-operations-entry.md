# R4a 数据运算工作区入口（T4.2，纯前端，无迁移）

日期：2026-11-05
分支：`feat/r4a-data-operations-entry`（基线 `main` = `0d4b3e37`）；PR：<https://github.com/Bert0000000000/MetaOntoOS/pull/29>
范围：数据中心的“数据运算”独立工作区入口，覆盖只读列式快照的列表、来源过滤与筛选/排序/聚合查询。
本文记录真实实现、实际运行输出与仍然存在的边界；未验证的内容不作为生产就绪证据。

## 1 本轮决策

- **只做前端入口。** 不做后端、宿主或迁移改动：列式快照的 `GET /api/data/columnar`、`POST /api/data/columnar/:id/query` 已存在，宿主白名单已包含两者（`integrations/dsh-workbench/src/data-api-host.mjs:56-58`）。本轮不新增路由，因此也没有白名单/宿主测试变更。
- **不新建平行目录。** 新组件挂在既有数据中心任务入口内，作为第 5 项“数据运算”；六项能力域（资产/集成/治理/运算/运行/服务）口径不变，现有六个任务入口的行为不动。
- **快照是唯一事实来源。** 列表、行数、列数、时间与摘要全部来自 `service.columnar()` 的返回；不估算总数、不生成示例快照。服务端一次最多返回 100 条，客户端只做展示层分页。
- **只读。** 不提供导出、删除、重建快照的入口；查询复用已有的 `DataQueryInput` 契约，调用方不能自带 SQL。
- **未实现能力明说。** 计算定义（保存查询/表达式/join、结果数据集、血缘）与指标语义层只显示“属于后续版本（R4b）”说明，不提供伪入口，也不使用 mock 数据填充。
- **失败不伪装成空。** 列表读取失败与“没有快照”分开呈现；非 401/403 的失败保留上一次成功读取的列表并显示错误；401/403 清空列表。
- **来源资产名是展示增强。** 快照契约只有 `sourceId`（资产 id）；名称来自目录第一页（`pageSize 50`），读取失败或未命中时退回短 id，不影响快照本身。

## 2 组件与导航

新增 `frontend/packages/workbench/src/features/data/DataOperationsWorkspace.tsx`：

- 读取 `service.columnar(signal)`，`AbortController` 在服务切换、刷新与卸载时取消旧请求。
- 快照列表：来源资产（解析名或短 id）、行数、列数、内容摘要前 12 位、创建时间、数值列数量；按来源资产下拉过滤；过滤后每页 10 条，页脚显示“显示 x–y 条快照，共 n 条”。
- 选中快照后展示快照事实（id、行数、列数、创建时间、摘要）并标注“只读、快照不可变”；查询区支持：
  - 过滤：列 / 比较方式（等于、包含、大于、大于等于、小于、小于等于、非空）/ 值，最多 5 条，空列或空值的条件不发送；
  - 排序：列 + 升/降序；
  - 聚合：计数 / 求和 / 平均 / 最小 / 最大；数值聚合必须显式选择列，否则执行按钮禁用并提示；
  - 分页：结果翻页复用上一次实际执行的查询（不重新读取当前草稿），每页 20 条；
  - 结果：聚合值、非数值/空单元格计数、行表、页码与总行数；空结果是独立状态，错误走 `role="alert"`。
- 空态：“还没有列式快照”并说明导出在数据资产的“数据内容”页；被过滤来源无结果时单独提示。
- 未接入 / 无权限：缺少 `columnar` 能力时提示“数据运算服务未接入当前工作区。”；401 提示重新登录；403 提示无读取权限。
- “打开来源资产”调用 `onOpenAsset(sourceId)`，由 `DataCenterPage` 复用既有导航（切到 `catalog` 并 `refresh(assetId)`），落点是该资产详情页（列式面板所在页），不新增路由。

导航改动（`DataCenterPage.tsx`）：

- `Work` 增加 `operations`；`works` 顺序为 数据目录 / 数据接入 / 业务对象 / 待处理 / **数据运算** / 运行记录 / 数据服务。
- 渲染分支与 `service` 同级：`<DataOperationsWorkspace service={service} onOpenAsset={id=>{setWork({owner,id:'catalog'});refresh(id);}}/>`。
- 样式复用 `moo-data-workspace`、`moo-dc-panel`、`moo-dc-run-list`、`moo-dc-pager`、`moo-object-table` 与现有设计令牌；`data.css` 仅补充 `.moo-data-operations` 作用域的查询网格与窄屏单列规则。

## 3 测试

新增 `frontend/packages/workbench/tests/data-operations.test.mjs`（6 项）：

1. 快照列表展示来源资产名、行/列数、创建时间，以及“后续版本”说明；未选快照时不出现查询区。
2. 来源过滤只保留对应资产；11 条快照时分页为 10 + 1，页脚文案正确。
3. 选中快照后发送准确的 `queryColumnar` 入参（过滤/排序/聚合），数值聚合未选列时按钮禁用；结果与聚合（含非数值计数）渲染。
4. 结果翻页复用已执行查询（第 2 页）；空结果显示“没有匹配的行。”；查询失败显示错误。
5. 服务未接入、403、普通读取失败分别给出独立状态；卸载会 abort 进行中的快照读取。
6. 数据中心入口出现“数据运算”，点击后挂载工作区，且 `onOpenAsset` 接线可回到目录并打开来源资产。

测试驱动 `data-integration-component-driver.mjs` 增加 `DataOperationsWorkspace` 导出。该驱动只渲染挂载的根组件，嵌套函数组件（`DcPageHead` 等）不展开；因此第 6 项验证的是入口与回调接线，子组件内部行为由第 1–5 项直接挂载覆盖。

## 4 真实验证（2026-11-05）

| 命令 | 结果 |
| --- | --- |
| `npm run typecheck --prefix frontend` | 通过（website + workbench，0 error） |
| `node --test frontend/packages/workbench/tests/data-operations.test.mjs` | **6/6 pass** |
| `node --test frontend/packages/workbench/tests/*.test.mjs` | **601/601 pass / 0 fail**（原 595 + 新增 6） |
| `npm run build --prefix frontend` | 通过（website vite build 44 modules） |
| `npm run typecheck --prefix integrations/dsh-workbench` | 通过（0 error） |

未执行 `dev:restart`，未在固定实例或浏览器中逐屏点击；“浏览器走查”验收项仍未完成。CI 未运行（GitHub Actions 账单停摆），本轮只 push + 开 PR。

## 5 边界与后续

- 列表分页、来源过滤在客户端完成；服务端一次最多返回 100 条，超出部分本页看不到。
- 来源资产名只解析目录第一页（≤50 个资产）；其余显示短 id，点击仍可打开资产详情。
- 快照不可变：页面上看到的行数/列结构就是导出时的结构；查询不会触发重新导出。
- 不提供快照删除/重建，也不支持 dataset/mapping 结果作为列式来源（T4.5，留 R4b）。
- 计算定义、结果数据集、血缘、指标 measure/dimension 与口径版本均未实现（T4.1/T4.3，R4b 起）。
- 组件事件测试不是浏览器验收；真实页面渲染、深色主题与窄屏需在实例更新后走查。
