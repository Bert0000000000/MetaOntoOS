# 本体版本权威改造 · 发布验证（2026-12-10）

发布对象：本地固定实例 `http://127.0.0.1:3103`（工作台）+ `127.0.0.1:3104`（API）。
发布判定：**可发布**（两位产品经理独立浏览器验收，Round 2 全部 PASS）。

## 1 发布版本

| 项 | 值 |
| --- | --- |
| 源码版本 | `c33600a18bd817173270e9d2603b67b582af5bd6`（工作树含本轮未提交改动） |
| clientSha | `191e3365eaff61d13f2718cc79fdd53f50c3c824db59a29abb74a20a051df2d5` |
| 个人运行时镜像 | `metaontoos-personal-dsh:0.2.3-alpha.2`，imageId `sha256:616ae7c6a88a1e81f8a3517924473da7759d276611f39c33ad157328269ee852` |
| 重建命令 | `npm run dev:restart` |
| 实例状态 | platformRunning = true，apiRunning = true |

## 2 质量门禁

| 项 | 命令 | 结果 |
| --- | --- | --- |
| 前端全量 | `cd frontend/packages/workbench && node --test tests/*.test.mjs` | 773 / 773 通过 |
| 后端相关单测 | `npx tsx --test tests/ontology-kernel-object-release.test.ts tests/ontology-kernel-service.test.ts tests/modeling.test.ts` | 53 / 53 通过 |
| 前端 typecheck | `npm run typecheck --prefix frontend` | 0 error |
| 后端 typecheck | `npm run typecheck --prefix backend` | 0 error |
| 宿主 typecheck | `npm run typecheck --prefix integrations/dsh-workbench` | 0 error |
| 前端构建 | `npm run build --prefix frontend` | 通过 |
| 合并质量门禁 | `node scripts/quality-gate.mjs` | 29 / 29 通过，0 失败 0 警告 |

> 说明：`npm test --prefix backend` 全量包含需要一次性数据库 opt-in 的用例（如 `recognition-link-database.test.ts`），在未提供 disposable workspace 时按设计拒绝；本轮未改后端，故以相关单测 + typecheck 作为回归证据。

## 3 浏览器验收（PM-B / PM-C 独立）

| # | 验收项 | PM-B | PM-C | 关键证据 |
| --- | --- | --- | --- | --- |
| 1 | 首页「本体版本 1.1 · 内核修订 2 · 310 个本体对象」，文案不再说「本体对象就是本体」 | PASS | PASS | `01-landing.png` |
| 2 | 已发布版本下对象状态为「已随本体版本 1.1 发布」，无「未发布草稿」 | PASS | PASS | `02-object.png` |
| 3 | 顶栏无「发布对象版本」，保留新建版本/保存草稿/发布校验/发布版本 | PASS | PASS | `02-object.png` |
| 4 | 对象页签恰好 8 个，无「版本」 | PASS | PASS | `02-object.png` |
| 5 | 数据摘要显示版本/100 条/数据修订/样本来源，无实例值；深链无 404、按类型过滤 | PASS | PASS | `03-data-summary.png`、`acceptance-pm-b/04-deeplink.png`、`acceptance-pm-c/04-deeplink.png` |
| 6 | 版本与发布仅本体版本 1.0/1.1，无对象归档/docs/auto-*，对比可用 | PASS | PASS | `04-versions.png`、`acceptance-pm-c/05-releases.png` |
| 7 | 五层页面（本体/语义/关系/动作/绑定）可打开无报错 | PASS | PASS | `05-mfg-summary.png` + PM 证据 |
| 8 | 数据中心独立可用（业务对象/数据目录） | PASS | PASS | PM 证据 |

首轮验收（Round 1）：除数据摘要深链外 7 项 PASS；深链把对象类型 id 当实例 id 传给数据中心，报 `OBJECT_NOT_READABLE`。修复为链接样本实例 id 后，Round 2 两位 PM 均判定可发布。

## 4 非阻塞遗留

| 级别 | 问题 | 处置 |
| --- | --- | --- |
| P2 | 数据摘要来源只显示 UUID，无人类可读数据集/运行名称 | 数据中心契约补名称字段后展示 |
| P2 | 数据中心属性血缘显示「无来源映射」，与已映射实例并存 | 数据中心血统口径单独修复 |
| P2 | 宿主 shell `GET /api/remoteConnection/loginUrl` 403 console 噪声 | dsh 宿主层，非平台业务 |
| P3 | 已发布只读态顶栏「新建版本」禁用，需走版本页「复制到新版本」 | 下一轮入口可发现性优化 |
| P3 | 数据摘要 tabpanel 与外层容器重复 DOM id `moo-object-data` | 可访问性清理 |
| P1 | 后端 `publishObjectRelease` 命令仍在（前端已无入口） | 下一轮 410 或改为纯审批记录 |

## 5 结论

本体平台的「版本」口径已收敛：整域本体版本是唯一发布/生效权威；对象类型不单独拥有版本；对象级 release、`auto-*`、语义副本、内核修订、数据批次不再被混称为版本；数据事实留在数据中心，本体中心只显示摘要与深链。两位产品经理独立验收通过，**本轮本地发布成立**。
