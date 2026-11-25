## 严重级 P2 · platform · A6 草稿工作台（新建本体→创建对象→Escape）

### 期望
对象创建过程中按 Escape 应回到对象目录或提供明确的「返回本体列表/关闭工作台」入口；关闭草稿箱后应回到可导航的对象目录，不丢失未保存草稿。

### 实际
按 Escape 打开全屏 `object-draft-inbox`（待完成 1，未命名本体对象，保存时间 01:03:27/01:16:58）并盖住编辑器；点击「关闭草稿箱」后仍停留在草稿箱/编辑器；面包屑「本体中心 / 对象目录」为纯 span 不可点击；侧栏仅切换对象目录/本体图谱/语义与口径/动作与编排/数据源绑定/版本与发布，无「返回本体列表」；浏览器后退落到 `/login` 营销页（「登录平台 / 正在准备登录...」），不是本体列表，未保存上下文丢失。

### 复现
登录 http://127.0.0.1:3103/workbench,点击侧栏 button[aria-label=本体中心] 进入「本体列表」（v23.1，34 对象）,点击「新建本体」进入本体工作台（版本 1·草稿·未保存）,点击「创建对象」→ 出现 [data-testid=object-creation],按 Escape → 出现全屏 [data-testid=object-draft-inbox]，background 编辑器不可达,点击「关闭草稿箱」→ 仍停留在草稿箱/编辑器，无返回本体列表控件,浏览器后退 → 退出工作台到 /login 营销页

### 证据
- verification/2026-11-26-round1/v1-semantic-config/shots/debug-after-new.png；verification/2026-11-26-round1/v1-semantic-config/shots/debug-after-escape.png；verification/2026-11-26-round1/v1-semantic-config/shots/a6-after-close-inbox.png；verification/2026-11-26-round1/v1-semantic-config/shots/a6-after-browser-back.png；frontend/packages/workbench/src/features/ontology/kernel/workbench/OntologyWorkbenchEditor.tsx:265-270；frontend/packages/workbench/src/features/ontology/kernel/workbench/ObjectCreation.tsx:33；frontend/packages/workbench/src/features/ontology/kernel/workbench/ObjectDraftInbox.tsx:20

### 疑似文件
- 待定位

### 建议 lint / 回归
- 待补
- 置信度：0

---
来源：R1-001（audit-semantic/F-001）· 2026-11-26 Round 1 只读审核。
修复时必须补测试；合并前必须通过本地质量门禁。