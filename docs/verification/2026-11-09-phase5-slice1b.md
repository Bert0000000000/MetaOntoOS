# Phase 5 Slice 1b 验证记录：semantic catalog workspaceActive

日期：2026-11-09。分支：`feat/ontology-platform-phase5`（基于 Slice 1，未推送/未合并 main）。

## 1 范围

把 `workspaceActive` 从内核模型目录扩展到 `GET /api/data/semantic/catalog` 及数据中台消费方：

- 后端 catalog 每个 model 新增 `activeInModel`、`workspaceActive`，`active` 原义不变；
- 宿主 catalog 透传并严格校验可选 marker；
- 前端新增统一选择器 `semantic-model-selection.ts`，marker 优先，声明 marker 后不回退其他 active，旧响应才回退；
- `SemanticDataExplorer`、`PlatformRecordsPanel`、`DataServiceWorkspace` 接入；
- API 契约/ADR/Phase 5 计划同步。

## 2 提交

`a4764741` `feat(data): extend workspaceActive to semantic catalog consumers`

## 3 门禁（Lead 独立复跑）

| 命令 | 结果 |
| --- | --- |
| `npm run typecheck --prefix backend` | 0 error |
| `npm run test:ontology-kernel-platform --prefix backend` | 56 pass / 0 fail |
| `node --test integrations/dsh-workbench/test/*.test.mjs` | 557 pass / 1 skip / 0 fail |
| `node --test frontend/packages/workbench/tests/*.test.mjs` | 696 pass / 0 fail |
| `npm run build --prefix frontend` | 通过 |

未做固定实例/生产数据库写入、未重启、未迁移；未做真实浏览器走查。

## 4 未解决边界

- 新后端 catalog 新增字段，旧工作台严格字段校验会拒绝；后端与工作台必须同批发布，宿主兼容两代响应。
- catalog 无分页，极大目录仍受 2 MiB 响应上限保护。
- 仍需 Phase 5 Slice 2（kernel-first 内部写）、Slice 3（revision/CAS）、Slice 4（旧读归档）、Slice 5（跨界面不变量/真实批次验收）。
