# 本体版本权威与数据摘要改造（2026-12-10）

## 1 背景

用户指出本体平台对「本体管理」的理解有误：本体管理包含本体、语义、关系、动作、数据五层；当前版本管理存在「非本体版本」；数据落在数据中心却能在本体引擎查看。三位产品经理独立分析并交叉讨论后，裁决为：

- 整域本体版本是唯一发布/生效权威；
- 对象类型是本体版本内的语义单位，不单独拥有版本；
- 对象级 release 降为内容审批记录，不再驱动 active/对象状态；
- 数据事实归数据中心，本体中心只保留绑定定义与只读摘要；
- `auto-*`、语义固定副本、内核 `revision`、数据批次都不是本体版本。

完整方案见 [合并方案](../discussions/2026-12-10-ontology-platform-merge.md)，决策见 [ADR 0022](../adr/0022-ontology-version-authority-and-data-summary.md)。

## 2 实现

| 事项 | 改动 |
| --- | --- |
| 对象状态由本体版本推导 | `ObjectVersions.tsx` 增加 `ObjectPublicationContext`；`ObjectTree.tsx` / `ObjectDirectoryPage.tsx` 传递 `published` + `modelVersion`；已发布版本显示「已随本体版本 vX 发布」，草稿显示「草稿 · 未随本体版本发布」 |
| 移除对象级版本语义 | 对象页签 9→8（删「版本」）；顶栏删「发布对象版本」；删对象发布 Modal、`nextObjectVersion`、`publishObjectRelease` 调用；`ReleasesPage` 删对象级归档段 |
| 版本目录过滤内部副本 | `model-directory.ts` 新增 `isInternalWorkingCopy` / `splitInternalVersions`；`ModelVersionDirectory` 用户列表排除 `auto-*`，另设「内部工作副本（N）· 非本体版本」区域 |
| 数据预览改摘要 | `OntologyObjectDataPreview` 改为「数据摘要（数据中心只读）」：`pageSize:1`，只显示本体版本、实例总数、数据修订、样本来源（数据集/映射运行/批次）与深链，不渲染任何实例值 |
| 深链修正 | 首轮验收发现 `#data-object=` 误传对象类型 id，数据中心按实例解析报 `OBJECT_NOT_READABLE`。改为传样本实例 `objectId`；无样本时不写 hash，只切数据中心面板 |
| 术语 | 首页、工作台头部、版本目录、发布确认统一「本体版本 / 内核修订」；首页文案改为「本体对象是本体版本内的语义单位」 |
| 数据模型名兜底 | `features/data/model-label.ts` 未登记 modelId 回退到真实 id，不再显示泛化「本体」 |

## 3 验证

| 项 | 命令/方式 | 结果 |
| --- | --- | --- |
| 前端全量 | `cd frontend/packages/workbench; node --test tests/*.test.mjs` | **772 / 772 通过** |
| 前端 typecheck | `npm run typecheck --prefix frontend` | 0 error |
| 后端 typecheck | `npm run typecheck --prefix backend` | 0 error |
| 宿主 typecheck | `npm run typecheck --prefix integrations/dsh-workbench` | 0 error |
| 前端构建 | `npm run build --prefix frontend` | 通过（website 190.40 kB / gzip 61.83 kB） |
| 固定实例重建 | `npm run dev:restart` | platformRunning/apiRunning = true；最终 clientSha `191e3365eaff61d13f2718cc79fdd53f50c3c824db59a29abb74a20a051df2d5`；imageId `sha256:616ae7c6a88a1e81f8a3517924473da7759d276611f39c33ad157328269ee852` |

浏览器冒烟（3103 真实 Chrome）：

- 首页：出现「本体对象是本体版本内的语义单位」「本体版本 1.1」「内核修订 2」，不再出现「本体对象就是本体」；
- 对象详情：出现「已随本体版本 1.1 发布」，全页无「未发布草稿」；无「发布对象版本」；
- 对象页签：`概览/属性/关联语义/关系/动作与编排/数据源绑定/规则与取值/数据摘要`（8 个，无「版本」）；
- 数据摘要（制造·设备台账 0001）：`v1.1（已发布）`、`100 条`、数据修订 `355`、样本来源含数据集/资产/映射运行/批次，无实例值；
- 版本与发布：只有「本体的版本记录」（1.0/1.1），无「对象级正式版本」，无 `auto-*`；
- 数据摘要深链（修复后）：点击后落到数据中心业务对象页，对象类型过滤为「制造·0001」，无 `OBJECT_NOT_READABLE`，可见记录；
- 独立浏览器验收（PM-B/PM-C）：首轮除深链外 7 项 PASS；深链为唯一阻塞项。修复为链接样本实例 id 后 Round 2 两位 PM 均判定 **可发布**，1–8 项全部 PASS。证据见 [发布验证](../verification/2026-12-10-ontology-version-authority/README.md)。

截图：`docs/verification/2026-12-10-ontology-version-authority/01-landing.png` … `05-mfg-summary.png`；深链修复后截图 `06-deeplink-fixed.png`。

## 4 边界与遗留

- 后端 `publishObjectRelease` 命令保留（18 个测试仍绿），但前端已无入口；P1 决定 410 或改为不移动 active 的纯审批记录。
- `auto-*` 目前只在前端版本列表过滤；服务端分页仍按含 `auto-*` 计数，P1 加 `kind` 字段做服务端过滤。
- `workspace-state.ts` 仍保留 3 处历史「对象版本」文案（兼容旧草稿恢复），未进入本轮术语守卫范围。
- `ObjectVersions` 组件保留但无渲染点，P1 删除。
- 工作树存在本轮之前未提交的数据中心/演示改动；本轮未回滚、未提交这些文件，质量门禁以本轮新增 diff 为准。
- 未做生产发布；仅本地固定实例重建。

## 5 回滚

本轮改动均为前端与文档，无数据库迁移。回滚：还原上述前端文件 → `npm run dev:restart`。后端命令与历史数据未变。
