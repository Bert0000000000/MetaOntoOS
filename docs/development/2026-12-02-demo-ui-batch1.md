# Demo 可见 UI 批 1 修复记录（2026-12-02）

| 项 | 内容 |
| --- | --- |
| 范围 | demo 前端（工作台 + 平台首页），不改后端、seed、3103/生产 |
| 输入 | Pixel《2026-12-02-demo-visual-review.md》批 1 + 两个渲染 bug |
| 边界 | 只改可见层；属性 label / 权限 capability 缺口按契约变更上报，不在前端硬造 |
| 结论 | 批 1 五组可见问题已修；前端测试 762/762，typecheck 0 error；demo 运行镜像已更新到新前端 |

## 1 改动

### 1.1 应用中心提案页

文件：`frontend/packages/workbench/src/features/application/AppPage.tsx`、`application.css`

- 三张提案卡不再显示 `object-poc-inventory v1.0`：卡片显示业务对象名、业务动作、业务记录键、before→after（已补偿显示 `12 → 14 → 12`）、发起人、相对剩余时间、提案号。
- 卡片的记录/target 信息来自每张卡自己的 `read`（列表契约只有 `targetCount`，没有业务键）；读取失败时退回对象名 + 目标条数，不显示技术对象 ID。
- 详情页：变更前/后单元格只放值，字段名进入「对比字段」；before 缺失显示 `— 未读取`，不再打印字面 `null`。
- 到期时间改为分钟级 `2026/12/2 06:05` + `剩余 N 分钟/小时`；终态提案显示发起时间。
- 禁用按钮：去掉 `:last-child` 的强调色，改为中性虚线 + `cursor:not-allowed`；可用按钮保留强调色。
- 发起人显示「计划员 / 仓库主管 / 客户访客」，原始 principalId 只在技术证据里。
- `精确金额 0` 改为「不涉及金额」。

### 1.2 访客错误态与写入口

文件：`integrations/dsh-workbench/src/framework/OrbitHome.tsx`、`use-ontology-orbit.ts`、`home.css`、`ObjectTypeDirectory.tsx`、`OntologyModelWorkspace.tsx`、`OntologyWorkbenchEditor.tsx`、`client.tsx`、`RecognitionBindingStatus.tsx`

- 首页模型读取失败时不再在 iframe 里显示一行 11px 灰字：改为标题 + 说明 + 「重新读取」「进入本体中心」两个操作，技术信息收进详情。
- 本体列表读取失败时显示「本体定义暂时无法读取」，不再同时出现「还没有本体对象」；错误码收进技术详情。
- 新增 `canWrite?: boolean` 贯通 `OntologyCenterPage → OntologyModelWorkspace → OntologyWorkbenchEditor`：
  - 只读身份不渲染「上传文档识别」「新建本体」，改显示「只读身份 · 不能上传或新建本体」；
  - 编辑器内保存/发布/新建版本按钮统一受只读约束。
- **临时口径**：工作台账号会话尚未暴露 ontology capability，`client.tsx` 以 `demo-viewer` 作为只读身份提示（仅影响 demo 访客，服务端仍逐次校验）。正式契约字段见 §4。
- 会话绑定提示不再直接露 `BINDING_UNAVAILABLE`，技术码收进详情。

### 1.3 物料页数据预览

文件：`ObjectDirectoryPage.tsx`、`OntologyObjectDataPreview.tsx`、`ontology.css`

- 删除外层重复的「数据预览」标题 + 说明，预览组件自己的头部和「打开数据中心 · 业务对象」按钮成为唯一入口。
- 记录标题改为业务码（`MAT-3004`），实例 UUID 与类型 ID 收进「技术标识」折叠。
- 数据来源行不再出现 `demo-ontology` / `object-poc-material`；模型与对象类型进入技术详情。
- 属性列回退：`fieldLabel` 去掉技术命名空间并映射常见后缀（code→编码、safety-stock→安全库存…），完整技术字段名保留在 `title`。**这是展示回退，不是契约替代**。

### 1.4 底部 AI 输入浮层

文件：`integrations/dsh-workbench/src/conversation-dock.mjs`

- compact composer 的 `data-composer-seat` 从透明改为不透明主题背景 + 18px 圆角 + 背景模糊 + 投影；表格文字不再从浮层后透出。
- 页面侧已有 `--metaontoos-composer-clearance` 与 `::after` 留白；批 1 未改滚动结构。

### 1.5 首页图谱标签

文件：`docs/prototypes/orbit/orbit.js`、`orbit.css`

- 根节点标签从「节点内 flex 排列 + 碰撞隐藏」改为「径向外置 + 常显」：按节点相对画布中心的方向计算标签中心，放在身体外接框外侧。
- 删除旧的 label 碰撞隐藏 pass；7 个根对象都能读到名称，且标签不压节点、互不重叠。
- `父子组织 0` 图例在无父子结构时隐藏；只保留有信息的「业务关系 7」。
- 未改：属性层 label（契约缺字段，见 §4）；节点大小编码。

## 2 验证

### 2.1 自动化

```text
npm run typecheck --prefix integrations/dsh-workbench         # 0 error
node --test frontend/packages/workbench/tests/*.test.mjs      # 762 pass（含新增 4 项批 1 回归）
```

新增 `frontend/packages/workbench/tests/batch1-visible-fixes.test.mjs`：

1. 提案时间/记录键/未读取兜底：分钟级、`剩余 N 小时|分钟`、不出现 `>null<`；
2. 数据页在预览组件存在时只渲染一份标题（tab 标签与对象按钮不计）；
3. `canWrite=false` 时上本体首页没有上传/新建按钮，`canWrite` 未传时保留；
4. `recordTitle`/`fieldLabel` 优先业务码与业务后缀。

更新 `ontology-data-preview.test.mjs`：数据来源行改为 `数据中心 · 已发布本体 v3`，断言技术标识折叠存在。

### 2.2 截图（demo 栈 3107，运行镜像 `sha256:ba6dd6c0…` 之后）

- 首页：7 个根对象标签全部可见、不压节点；图例只剩「业务关系 7」。
- 提案页：三卡业务对象/动作/记录/before→after 不同；pending 卡显示「计划员发起 · 剩余 N 分钟 · 到期 2026/12/2 06:05」；补偿卡显示 `12 → 14 → 12`；详情无 `null`、无秒。
- 物料数据预览：只有一份「数据预览」；标题 `MAT-3004`；技术 ID 折叠；属性列显示「编码/名称/类型」。
- viewer 本体中心：7 对象正常、无 `MODEL_API_UNAVAILABLE`、无「还没有本体对象」、无上传/新建按钮，显示只读身份提示。

截图暂存于本轮会话，最终基线建议在 `verification/demo-rehearsal/screens-final/` 重拍（见 §5）。

## 3 demo 运行镜像

这批改动包含 `docs/prototypes/orbit` 源与工作台 client 包，**只重启 demo 栈不会生效**：个人运行时镜像 `/opt/metaontoos` 是构建期快照。

本轮已执行：

```powershell
cd integrations/dsh-workbench
$env:METAONTOOS_PLATFORM_DIR='.local/demo'
node scripts/build.mjs --platform
$env:METAONTOOS_PERSONAL_CLIENT_FILE='.local/demo/plugin/client.js'
node scripts/build-personal-runtime.mjs
```

然后在浏览器（具有 `dshAdmin` 的账号）调用：

```text
POST /metaontoos-platform/dsh-update {"version":"0.2.3-alpha.2"}
```

该接口只重建当前账号的个人运行时容器，不重启 API/共享配置。最终镜像 `sha256:ba6dd6c0…`（以构建输出为准），`clientSha` 见 `.local/personal-runtime-image.json`。

## 4 需要契约/产品拍板的缺口（未硬改）

| # | 缺口 | 影响 | 建议 |
| --- | --- | --- | --- |
| C1 | 属性/对象缺业务 `label` 字段 | 物料页属性、数据预览列仍只能按技术 ID 回退；对象 key/身份 ID 仍技术化 | 语义契约给 `properties[].label`、对象 `displayName`；前端 `label ?? 技术名` |
| C2 | 提案列表只有 selection/count，没有业务记录键、发起人、before/after | 卡片要逐条 `read`，N+1；列表页无法纯读展示 | `GET /proposals/list` 增加 `targetBusinessKeys`、`proposerPrincipalId`、`before/after` 摘要（或批量 detail 端点） |
| C3 | 账号会话没有 ontology 写能力字段 | 前端只能靠 `demo-viewer` 临时名单隐藏写入口，不能通用于生产角色 | `GET /auth/session` 或模型响应增加 `capabilities:{ontologyWrite:boolean}`，前端不再猜 |
| C4 | 数据目录「业务关联 = 未登记」语义 | 7/7 未登记看起来像故障（Keel 已确认是没有 mapping run） | 文案改「尚未建立业务映射」；补 mapping run 或演示前现场登记（Pixel V5） |
| C5 | 品牌 `HuntianOS` vs `MetaOntoOS` | 客户会问到底叫什么 | 用户拍板后改 demo 共享配置一处 |

## 5 演示前重拍清单

1. 重新 seed / gate 后，用 **demo-admin（demo.owner@）** 而非 operator 复盘确认组与提案按钮；operator 已被移出确认组。
2. 5 身份逐页截图到 `verification/demo-rehearsal/screens-final/`：
   - admin：提案页、物料预览、共享配置；
   - viewer：首页（7 标签）、本体中心（只读提示）、物料数据预览（安全库存隐藏）；
   - planner/warehouse/buyer：首页与共享配置只读/403 业务文案。
3. 数据预览滚到底部确认表格最后一行不被 composer 遮挡（本轮已留 clearance，截图只截到首屏）。
4. 若正式演示前再改工作台前端，必须重跑 §3 的镜像构建 + `dsh-update`，否则运行态仍是旧前端。

## 6 未改动 / 边界

- 未改后端权限代码、seed、模型 digest、共享配置、3103/生产。
- 未补 mapping run；未做表格列化（Pixel 批 3）。
- 未做品牌全站替换、导航裁剪、场景卡；未改暗色主题。
