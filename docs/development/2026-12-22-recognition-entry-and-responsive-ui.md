# 恢复文档识别入口与工作台窄屏适配（2026-12-22）

> 状态：本地实现、单元回归和三视口真实 Chromium 验证通过；待生产验证。文档识别复用既有真实识别服务与审核面板，本轮没有改识别算法、上传契约或采纳发布边界。
>
> 后续修订（同日）：早先为确保工作室可见而启用的 fixed 全屏方案会覆盖 DSH 导航；已在 [本体工作台嵌入宿主：保留导航、恢复独立滚动](./2026-12-22-ontology-host-embedded-layout.md) 中改为嵌入宿主主面板并保留独立滚动。本文验证的识别入口恢复与响应式表单修复本身继续有效；「全宽铺满」应以新记录为准。

## 1. 用户反馈与根因

用户反馈：“文档上传识别这个功能还有吗？我看好像没有了。需要补回来。另外我看部分UI显示有问题，需要调整一下。”

**识别入口丢失**：九页签工作室替换默认工作台后，上传识别按钮仍只存在于旧工作台内部编辑页，工作室总览、领域页与本体编辑页都没有触发点。识别后端、面板组件和 `#ontology-recognition` 保留路由仍在，并没有被删除。这不是识别服务失效，而是默认产品路径不可达。

**窄屏视觉缺陷**：属性契约表在 1280×720 下横向超出内容区，右侧编辑/移除操作列被裁，较长的属性 key 被逐字折断；九页签单行滚动把末尾“版本与发布”藏出视口；总览统计副文案被省略号截断，“添加对象类型”按钮折成两行；动作契约两张卡片在宽屏使用 `auto-fill` 只占半行。

## 2. 实现

### 2.1 把识别入口接回正式工作台

- [OntologyLifecycleStudio.tsx](../../frontend/packages/workbench/src/features/ontology/kernel/OntologyLifecycleStudio.tsx) 增加可选 `onOpenRecognition`。只有可写且宿主/中心提供打开能力时，才在领域总览、领域页、本体 hero 显示“⇪ 上传文档识别”。只读或无识别实现不显示假入口。
- [OntologyCenterPage.tsx](../../frontend/packages/workbench/src/features/ontology/kernel/OntologyCenterPage.tsx) 当收到真实识别服务时，把 `RecognitionToolPanel` 作为工作室之上的并行覆盖层打开，不切换 `legacyRoute`，也不卸载已挂载的 `OntologyLifecycleStudio`，因此不会因为打开识别而丢掉未保存草稿。关闭后回到原工作室。没有本地识别服务时保留宿主 `onOpenRecognition` 回调回退。
- 原 `#ontology-recognition=<taskId>` 深链、旧工作台保留入口及真实服务的上传→解析→候选审核→确认采纳→内核草稿边界均保留，没有新增 mock 或绕过宿主令牌的调用。

### 2.2 响应式排版调整

- [ontology-lifecycle-studio.css](../../frontend/packages/workbench/src/features/ontology/kernel/ontology-lifecycle-studio.css)：九页签 `flex-wrap:wrap`，在空间不足时完整换到第二行，不静默横向滚动；动作卡片网格 `auto-fit`，两张卡在宽屏铺满内容区。
- 总览统计在视口 ≤1560px 使用四列，副文案允许自然换行，不再单行省略；“添加对象类型”链接不换行。
- 对象/接口属性表 `min-width:900px` 并分配列最小宽，key 与行操作不折行；外层保留横向滚动，操作列 sticky 固定在右侧，横滚到任意位置仍可直接编辑/移除。
- [OntologyModelingPanels.tsx](../../frontend/packages/workbench/src/features/ontology/kernel/OntologyModelingPanels.tsx) 给可编辑操作表头独立类名，与正文单元格共用 sticky 规则。

## 3. 验证与证据

以下均为 Windows 本机固定开发实例（`http://127.0.0.1:3103`，开发内核数据），不是生产或线上验收。

| 检查 | 结果 | 边界 |
| --- | --- | --- |
| 识别入口单元回归 | `node --test frontend/packages/workbench/tests/ontology-recognition-entry.test.mjs`：3/3 exit 0 | 覆盖工作室可写显示/只读隐藏/无实现隐藏、中心并行 overlay 不卸载 Studio、关闭回到工作室、无服务时回退宿主回调 |
| 响应式与识别目标回归 | `node --test frontend/packages/workbench/tests/ontology-recognition-entry.test.mjs frontend/packages/workbench/tests/ontology-studio-responsive-layout.test.mjs frontend/packages/workbench/tests/recognition-tool-panel.test.mjs frontend/packages/workbench/tests/recognition-panel-ux.test.mjs`：20/20 exit 0 | 响应式断言的 4 个用例位于 `ontology-studio-responsive-layout.test.mjs`，其余 16 项来自新旧识别入口/面板回归 |
| 全量工作台测试 | `node --test frontend/packages/workbench/tests/*.test.mjs`：964/964 exit 0 | 纯 Node/React 渲染与契约回归，不等于真实浏览器或真库 |
| 类型检查与构建 | `npm run typecheck --prefix frontend/packages/workbench`、`npm run build --prefix frontend` exit 0；`npm run dev:restart` exit 0，`platformRunning/apiRunning=true` | 已把新前端和宿主样式装到本机固定实例；未发布生产 |
| 真实浏览器识别的入口与只读审核 | `node verification/ui-audit-20261222/probe-recognition.mjs`：入口可见并可点击，面板真实加载任务列表与既有候选审核内容，Studio 仍挂载，关闭后回到工作室，`pageErrors=[]` | 只读打开既有任务，未新建上传、未触发 AI 重析、未采纳或发布；新文件上传与识别执行不在本轮改动范围 |
| 三视口真实 Chromium 排版验收 | `node verification/ui-audit-20261222/postfix-regression.mjs`：1280×720、1366×768、1600×1000 三视口均 exit 0，`pageErrors=[]` | 登录→本体中心→设备运维本体→逐一点击九页签并截屏；证据目录 `verification/ui-audit-20261222/postfix/` 与 `regression.json` |

三视口实测：

- **页签与溢出**：三个视口下九个页签的全部按钮矩形均在视口内；页面无整体横向溢出。1280/1366 下最后“版本与发布”自然换到第二行，1600 下保持单行。
- **总览**：7 张统计卡在 1280/1366 为 4 列、1600 为 7 列；统计文字无 ellipsis 截断，小字为正常换行；“＋ 添加对象类型”保持单行。
- **对象/接口契约表**：1280 下内容窗口 641px，对象/接口表宽 908/902px，可横滚到最右端（对象 `scrollLeft=267`、接口 261）；编辑/移除按钮在滚动前后坐标一致（sticky x=1142）。1366 下同样 sticky x=1228 不变。1600 下无需横滚且全部可见。`equipmentId`、`name` 等 key 均为单行。
- **动作契约**：两卡均可见且占满可用行宽。1280 两列各 455px（可用行宽 910px + 12px 间距）；1366 两列各 498px（996px + 12px）；1600 两列各 615px（1230px + 12px）。不再挤在左半行。

## 4. 防复发与边界

- [缺陷台账](../quality/recurrence-register.md) 已登记 `UI-ONTO-RECOGNITION-ENTRY-LOST`、`UI-ONTO-STUDIO-NARROW-CLIPPING`，各附可执行回归命令，状态为“已修复待生产验证”。
- 本轮只恢复默认九页签工作台的识别入口与上列排版问题，不宣称识别算法、上传解析成功率、生产识别供应商或新任务采纳发布已端到端验证。已有任务面板仅只读打开；真实识别服务或浏览器探测不可用时，应分别记录为未验证。
- 响应式真实浏览器验收覆盖桌面三视口 1280×720 至 1600×1000；未覆盖移动端/触屏、全部浏览器或生产代理路径。
