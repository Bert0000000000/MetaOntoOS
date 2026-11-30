# Round9 核心域 API 验收（verify9-core）

- 仓库：`D:\Hermes\Workspace\10_Projects\MetaPlatform-Ontology`
- HEAD：`ede4f620577fc49d63c5dbf627998a546e6e8e54`
- 验收时间：2026-11-30 06:33Z（Asia/Shanghai 14:33）
- 方式：本地只读 HTTP 验收（网关 3103 / 后端 3104），账号 `0c70afbb-ec57-4b6e-ae1a-ad77a12aec4e`，principal `local-operator`，未改代码、未 git、未重启、未发布/激活/回滚、未改共享策略或凭据、未执行应用提案写路径。

## 结论

- 核心域 API 在 round9 范围内**未复现 P0/P1/P2 功能缺陷**：145 项判定检查中 143 通过、2 项因数据缺失未执行、0 失败。
- 跨视图一致性成立：内核 active 指针（revision 6 / snapshot-5 / digest `111e64f0…`）在 `models/active`、版本详情、semantic catalog 三处一致；注册草稿 digest `880826ab…` 与内核 `auto-23` 一致；published 11 个与 semantic catalog 11 个一致。
- 只读隔离成立：全部探针结束后 active 指针未变，应用提案列表状态/revision 未变，被拒写请求无副作用。
- 仅 3 条 P3 观察项（见下），其中 2 条为网关契约收窄/契约字段不一致，1 条为品牌资源命名，均无已复现的用户可见功能中断。

## 覆盖矩阵

| 范围 | 状态 | 关键结论 |
| --- | --- | --- |
| 本体中心：注册模型/草稿/归档/退役 | verified | registration-context revision 28 / auto-23 / digest 与内核草稿一致；drafts 13 条；archive 冻结 revision 22；legacy `/model` 410 符合预期 |
| 本体中心：内核模型/版本/激活指针 | verified | 17 个版本（6 draft/11 published），workspaceActive 唯一指向 snapshot-5；版本链 22/23.1/23.2/auto-23/snapshot-4…7 可读 |
| 本体中心：对象/关系/路径 | partial | 对象 1224 条、详情 revision 语义确认（1 存在，2/0 404，abc 400）；关系事实 0 条、paths 空结果，仅覆盖空分支 |
| 本体中心：动作/流程/规则/来源绑定 | partial | 动作/流程/规则仅在注册模型 working 待提交编辑中；内核 active definition 只有 objects/relations + sections 元数据，未携带 actions/flows/rules（设计/契约待确认，非已复现缺陷） |
| 应用中心：应用/提案/能力 | verified | 1 个已发布应用（snapshot-5 / partner 1.1 / maintain-partner / partner-maintenance）；提案 10 条；capability executable + HUMAN_CONFIRMATION_REQUIRED |
| 应用中心：确认/执行/补偿/幂等 | partial | 仅验证拒绝路径（409 STALE/NOT_CONFIRMED/NOT_COMPENSABLE），调用前后状态不变；成功路径与幂等命中未执行（写路径不动） |
| 应用中心：执行策略/权限 | verified | amount 0 → allow（policy v1 预授权）、amount 999999 → confirm（工作台操作员/30 分钟）；已发布应用编辑/发布 409 NOT_EDITABLE |
| 共享配置 | verified | revision 374，成员 18/角色 18/策略 3（1 active）/组 1/凭据 1（仅引用）/资源 8；parameters 多中心可解析；credentials/check 有效与越界分支正确 |
| 知识库 | partial | documents 5 条含来源绑定与 digest；search/combined/similar 均 200；ingest 状态无只读端点；单管理员账号下权限继承不可区分 |
| AI 接入 | partial | employees 4、model-credentials 1；resources 0、runs 0，资源版本/调用/运行事件端点无可测数据 |
| 首页/工作台状态 | verified | dsh-runtime applied v44；dsh-version 0.2.3-alpha.2 current；config account/personalRuntime；registration-context 与 active 一致 |
| 跨视图一致性与只读隔离 | verified | active digest/catalog 计数/注册草稿 digest 一致；探针后指针与提案状态未变 |

## 发现（P3）

### core9-f1 共享配置历史接口经网关拒绝 limit 查询参数

- `GET /shared-api/history?limit=5` → **400** `{"message":"请求路径无效。"}`；不带参数的 `/shared-api/history` → 200（100 条）。
- 后端 `backend/src/shared/repository.ts:125` 支持 limit（默认 100），但网关 shared-api host 无查询白名单；工作台 `frontend/packages/workbench/src/services/http-shared-service.ts` 调用时不带查询参数，因此**无用户可见功能中断**，属契约收窄。
- 复现：登录（带 `Origin: http://127.0.0.1:3103`）→ 带 cookie 与 `x-metaontoos-account-match` GET `/shared-api/history?limit=5`。
- 证据：`round9/evidence-core9/deep.json`（S3）。

### core9-f2 evaluate 对非法金额返回 decision=deny 但 access 仍为 true

- `POST /shared-api/evaluate` body `{"subjectId":"local-operator","resourceId":"application","action":"write","amount":-1}` → **200** `{"decision":"deny","access":true,"reason":"业务动作金额必须是非负有效数值。",...}`。
- 源码 `backend/src/shared/domain.ts:108` 该分支返回 `{...result, decision:'deny', reason}`，未把 `access` 置 false；其余 deny 分支均 `access:false`。工作台 `AccessProbe.tsx:18` 只读 `decision`，因此**无用户可见误判**，属契约字段不一致。
- 证据：`round9/evidence-core9/deep5.json`（R19）。

### core9-f3 品牌资源命名 HuntianOS 与平台名 MetaOntoOS 不一致（观察项）

- `GET /shared-api/state` → 200；`state.brand.effective.iconSvg/wordmarkSvg` 内含 `aria-label="HuntianOS icon"` 与 `<title>HuntianOS icon</title>`，而 `state.settings.effective.platformName="MetaOntoOS"`。
- 可能是品牌资源文件命名/种子数据，不构成功能缺陷；建议确认品牌命名口径。
- 证据：`round9/evidence-core9/deep4.json`（Q9b）。

## 关键交叉验证

| 校验 | 结果 |
| --- | --- |
| models/active vs 版本详情 vs catalog digest | 三处均为 `111e64f0…`，revision 6，snapshot-5 |
| 注册草稿 vs 内核 auto-23 digest | 均为 `880826ab…`，revision 28 |
| published 数量 vs semantic catalog 模型数 | 11 == 11 |
| 应用 modelVersion vs active 版本 | snapshot-5 == snapshot-5 |
| capability vs 应用详情 | action maintain-partner / flow partner-maintenance 与 app 详情一致 |
| 探针前后 active 指针 | revision 6 / snapshot-5 未变 |
| 探针前后提案状态 | pending/succeeded/confirmed revision 未变 |
| 被拒写请求副作用 | 无（列表状态一致） |

## 未覆盖与限制

1. **关系事实为空**：snapshot-5 semantic relations 0 行（模型定义 39 个关系类型），关系明细/路径只覆盖空结果；需有真实关系数据的实例补测。
2. **知识 ingest 状态**：无只读 ingest 状态端点，只能从 documents 的来源字段间接观察。
3. **应用成功写路径**：confirm/execute/compensate 成功与幂等命中未执行（按只读要求），仅验证拒绝路径。
4. **权限继承**：单管理员账号无法区分 RLS/字段掩码；hiddenFields 恒为空。
5. **AI 资源/运行**：resources 0、runs 0，资源版本/发布/调用/运行事件端点无可测数据。
6. **内核 active definition 未携带 actions/flows/rules**：与 `backend/src/ontology-kernel/contracts.ts:24` 注释（sections 承载 typed core 之外的 actions/flows/bindings/rules）存在差异，但应用中心动作/流程解析正常，未构成可复现缺陷，建议架构确认。
7. **发布/激活/回滚**：只读检查已有记录与指针，未执行写操作。

## 判定纪律说明

- `deep3` 的 P13–P15（对象详情带 modelId/version → 400）与 `deep2` 的 P4（对象详情 `revision=6` → 404，期望 200）为**测试脚本期望错误**，已由 `deep4` Q1–Q5 修正；不计入 fail，原始记录保留在证据中。
- `deep.json` 的 O7/O9（对象/关系明细取样）因列表无可用行未执行，计 blocked 2。
- 登录缺 `Origin` → 403、业务请求缺账号匹配头 → 409 `ACCOUNT_CHANGED`，均为预期门禁，不是缺陷。
- 未把网关未暴露的 `/ontology-kernel-api/status|projection|catalog`（400）与 `/semantic-data-api/measures` GET（400）当作缺陷：这些是宿主白名单未开放的路由，工作台客户端只使用 `models/active`。

## 证据清单

`round9/evidence-core9/`：

- `discover.json` — 首轮 22 项发现式探针（home/ontology/shared/knowledge/AI/application）
- `deep.json` — 53 项核心域探针（含 H/O/A/S/K/AI 系列）
- `deep2.json` — 18 项续测（registration/knowledge/shared 明细）
- `deep3.json` — 14 项守卫探针（对象详情参数、应用不可编辑、共享参数/凭据）
- `deep4.json` — 13 项修正与分布（对象 revision 语义、模型状态分布、effective 配置）
- `deep5.json` — 21 项边界与契约探针（kernel 路由白名单、分页/条数边界、evaluate 金额）
- `deep6.json` — 8 项提案守卫（confirm/execute/compensate 拒绝路径与状态对比）
- `models-full.json` — 17 个内核模型版本的完整清单与 active 定义形状
- 脚本：`round9/discover-core9.mjs`、`deep-core9.mjs`、`deep-core9b.mjs`、`deep-core9c.mjs`、`deep-core9d.mjs`、`deep-core9e.mjs`、`deep-core9f.mjs`、`_models.mjs`

证据文件不含密码/Cookie；凭据仅从环境变量读取。
