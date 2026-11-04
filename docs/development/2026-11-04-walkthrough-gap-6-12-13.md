# 走查条目 6/12/13：路径查询、执行策略引导与禁用原因（2026-11-04）

**背景：** [2026-10-27 走查复核](../verification/2026-11-04-walkthrough-gap-recheck.md)
- 条目 6：数据中心“数据运算”只有聚合，路径查询只有后端/契约/宿主，没有前台视图；
- 条目 12：应用中心直接暴露 `APPLICATION_POLICY_UNAVAILABLE`，没有可执行说明与配置入口；
- 条目 13：“生成待确认提案”按钮禁用时没有可见原因。

**边界声明：** 本任务只改前端（工作台组件、样式、宿主客户端导航）与测试；未改后端路由/业务逻辑、未加迁移、未改宿主白名单（`/paths` 与参数校验本来就存在）、未动生产、未合并 PR。

## 1 条目 6：业务对象路径查询接入工作台

**修改：**
- `frontend/packages/workbench/src/features/data/SemanticDataExplorer.tsx`
  - 在“业务对象”工作区新增 **路径查询** 面板：
    - 起点/终点对象 ID 输入，可用当前页对象 `datalist` 选择，也可手工输入；
    - 提交前分别调用 `service.object(id)` 校验对象存在且属于当前选中的已发布模型版本；不存在/不可读时显示 `OBJECT_NOT_READABLE`，模型不一致时显示 `OBJECT_MODEL_MISMATCH`，不会把“读不到”伪装成“没有路径”；
    - 最大深度 1–4（默认 3）、最多路径 5/10/20（默认 10），全部沿用服务端上限；
    - 调用现有 `SemanticDataService.paths` → 宿主 `semantic-api-host` → 后端 `GET /api/data/semantic/paths`，携带当前 `dataRevision`；
    - 展示每条路径的节点（名称/类型/对象 ID/修订）、关系类型与关系 ID、跳数（`relations.length`）；
    - 空结果、加载中、服务端错误（保留 `message · status · code`）、`truncated` 截断提示分别呈现；截断时明确写“未显示的部分不代表不存在”；
    - 路径查询是只读 GET；没有新增写操作。
- `frontend/packages/workbench/src/features/data/semantic-data.css`：路径面板、节点/关系链、窄屏布局样式。
- `frontend/packages/workbench/tests/semantic-components.test.mjs`：新增 2 个组件测试（参数正确、节点/关系/深度渲染；空结果、403 错误码、终点不可读且不发起路径请求）。
- `frontend/packages/workbench/tests/semantic-http.test.mjs`：新增路径 HTTP 契约测试（URL 参数、GET、默认/显式深度与上限、非法参数拒绝）。

**契约对齐：** 现有 `SemanticPathQuery` 只有 `modelId/version/from/to/maxDepth/limit/dataRevision`，没有关系类型或方向字段；后端 `path-query.ts` 在所选模型内按无向关系搜索。为避免伪造能力，本轮 UI **不提供无效的“关系类型/方向”筛选**，只展示每条路径实际使用的关系类型，并在面板文案中注明“当前接口不按关系类型或方向过滤”。若后续契约新增这些参数，可在同一面板补充。

**宿主：** `integrations/dsh-workbench/src/semantic-api-host.mjs` 已放行 `/paths`，并校验必填 `modelId/version/from/to`、`from!==to`、`maxDepth` 1–4、`limit` 1–20、唯一参数与规范查询串；`semantic-api-host.test.mjs` 已有对应用例，本轮无需修改宿主。

## 2 条目 12：执行策略缺失时的可执行说明与入口

**修改：** `frontend/packages/workbench/src/features/application/AppPage.tsx`
- 新增纯函数 `capabilityGuidance(capability)`，返回 `{level,title,hint,code,center?}`：
  - `executable` → “可执行（须人工确认）”，说明确认后再显式执行；
  - `queryable` / `APPLICATION_DEFINITION_ONLY` → “可以查询，但尚不能生成提案”，说明只有定义、需执行方注册执行能力；
  - `definition-only` / `APPLICATION_NO_BOUND_DATA` → “尚未绑定可读取的数据”，引导先绑定来源；
  - `unavailable` + `APPLICATION_POLICY_UNAVAILABLE` → “执行策略未发布或未覆盖当前动作”，引导到「共享配置 · 执行策略」发布后重试；
  - 其他 `unavailable` 保留技术码，提示核对执行策略、授权与来源绑定。
- 新增 `CapabilityBadge`：主文案是可执行说明，技术码作为次级信息放在 `技术码 <code title=...>`；只有存在 `provider` 时才显示执行能力，不再对策略缺失误写“无已注册执行能力”。
- 入口：`AppPage` 新增可选 `onOpenCenter(center)`；宿主 `client.tsx` 把它接到现有 `ctx.layout.selectPanel('metaontoos-center-SHARED')`，并写入 `#shared-policies`；`SharedPage` 识别该 hash 后打开“执行策略”页签。无导航回调时（如其它嵌入场景）显示文字路径“请从侧边栏进入「共享配置」，打开「执行策略」页签”，不伪造跳转。
- 测试：`application-rendering.test.mjs` 新增能力引导与渲染用例（主文案不含技术码、技术码保留、共享配置入口、`data-level/data-code`）。

## 3 条目 13：禁用按钮的可见原因

**修改：** `frontend/packages/workbench/src/features/application/AppPage.tsx`
- 新增 `proposeDisabledReason(capability)`：
  - `executable` → 无原因，按钮正常可用；
  - `queryable`（仅定义）→ “该动作只有定义，尚未注册执行能力；需执行方注册后才能生成待确认提案。”；
  - `definition-only`（未绑定数据）→ “该动作尚未绑定可读取的数据；需先绑定来源数据后才能生成待确认提案。”；
  - `unavailable` → “当前动作未开放执行；请先按上方说明处理执行策略或权限限制后重试。”；
  - 能力读取中 → “正在读取动作能力；读取完成后才能判断能否生成待确认提案。”。
- 新增 `ActionBar`：禁用原因以 `role="note"` 显示，按钮通过 `aria-describedby="application-propose-reason"` 关联；禁用条件与后端判定不变（`capability.status==='executable'` 才可用）。
- 样式：`application.css` 增加能力区等级色、原因文本与入口按钮。
- 测试：覆盖 executable/queryable/definition-only/unavailable/读取中五种状态的按钮禁用、`aria-describedby`、原因文案与 id 关联。

## 4 验证记录（真实运行）

```bash
npm run typecheck --prefix frontend                          # 0 error
node --test frontend/packages/workbench/tests/*.test.mjs     # 557 tests, 557 pass
npm run typecheck --prefix integrations/dsh-workbench        # 0 error
node --test integrations/dsh-workbench/test/*.test.mjs       # 563 tests, 562 pass, 1 skipped
npm run build --prefix frontend                              # vite build 通过
```

## 5 未解决与边界

1. **未做真实浏览器/固定实例验收：** 本轮未连接 `127.0.0.1:3103/3104`，未生成截图；结论为组件测试、HTTP 契约测试、宿主测试与 build 通过的代码事实。CI 的 Browser 门禁继续覆盖工作台渲染。
2. **路径查询的关系类型/方向：** 现有后端契约不支持，UI 按实际契约实现 `from/to/maxDepth/limit`，未提供无效筛选；这是与走查要求字面描述的已知差异。
3. **条目 12 入口：** 目标是共享配置中心并定位“执行策略”页签；若宿主未注入 `onOpenCenter`，只显示路径说明，不做伪跳转。
4. **未改行为：** PR #16 的列头业务名与合计文本保持不变；后端 `APPLICATION_POLICY_UNAVAILABLE` / `APPLICATION_DEFINITION_ONLY` 判定保持不变。
