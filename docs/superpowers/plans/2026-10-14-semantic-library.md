# ONTO-01 语义库可交互原型实施计划

> **For agentic workers:** 使用 subagent-driven-development 分工；按任务核对文件与交互证据。

**Goal:** 制作覆盖 ONTO-01.01–04 的可交互语义库，语义条目允许独立发布，每完成模块供用户评审。

**Architecture:** 静态 HTML 工作台、独立样式、语义状态模型和交互控制器。示例状态保存于浏览器本地，可重置；源结构、知识资料和其他模块引用为明确标注的示例。条目编辑、核对、发布与版本历史按条目隔离。

**Tech Stack:** 原生 HTML/CSS/JavaScript；Node 内置测试；本机 Playwright Chromium；无外部页面依赖。

**Spec:** [首模块页面方案](../../prototypes/ontology/ONTO-01-page-plan.md)，结合用户于 2026-10-14 明确选择“可以独立发布”。

## 全局约束

- 不改变 Q-01/Q-02 已确认主责。
- 固定展示“原型 · 示例数据”，写入、查询、核对和发布均为模拟。
- 语义条目可以独立发布；依赖核对和具体权限过程仍属原型建议，不能记为用户已确认。
- 不预设必须由另一人审批；展示内容核对与权限情境。
- 已发布版本与草稿分别展示；编辑、保存及其他条目的发布不会改变历史版本。
- 架构共识、原型制作完成、浏览器验证和用户评审状态分别记录。
- 不提交、推送、部署，不改动数据库或现有服务。

## 文件与接口

| 文件 | 职责 |
| --- | --- |
| docs/prototypes/index.html | 五中心工作台、模块导航、可访问页面与抽屉容器 |
| docs/prototypes/assets/prototype.css | 统一视觉、键盘焦点和窄屏布局 |
| docs/prototypes/assets/semantic-state.js | 示例数据、校验、草稿核对、独立发布和版本快照 |
| docs/prototypes/assets/prototype.js | 目录、详情、六类编辑、映射、依据、版本、状态情境和本地保存 |
| docs/prototypes/tests/semantic-state.test.cjs | 独立发布隔离、历史版本、权限及无效内容测试 |
| docs/prototypes/tests/browser-check.cjs | 实际浏览器关键路径、必要状态、刷新和窄屏检查 |
| docs/adr/0010-independent-semantic-publication.md | 仅记录用户已确认的语义条目独立发布粒度 |

状态模型为 `store = {schemaVersion: 1, items: []}`。每个条目保存 `id, versions, draft, review, deprecated`。版本含 `version, snapshot, publishedAt`；snapshot 是发布时深复制，不与草稿共享可变字段。

状态模型导出 `createDemo()`、`validateDraft(draft, items, exceptId)`、`saveDraft(store, id, draft)`、`createItem(store, draft)`、`reviewItem(store, id, role)`、`publishItem(store, id, role)`；操作返回 `{ok, errors}`，创建额外返回 `id`，发布额外返回 `version`。通过 CommonJS 与浏览器全局暴露同一实现。

## 任务 1：共识同步与状态初始化

- [x] 新增 ADR 0010，限制确认范围为语义条目独立发布。
- [x] 同步架构 JSON、MD 和 HTML 内嵌数据的共识和来源；保留 47 模块 / 200 功能点。
- [x] 更新页面方案和台账，ONTO-01 为“制作中”；不推断其余页面和架构细化获得用户确认。
- [x] 核对 JSON 与 HTML 数据一致、待讨论问题状态未改变。

## 任务 2：语义状态模型

- [x] 先写并运行 Node 测试，确认缺少实现导致预期失败。
- [x] 实现六类语义示例、草稿校验、映射状态及来源引用。
- [x] 保存草稿清除此前核对；核对关联草稿内容签名。
- [x] 发布需核对当前内容与范围、来源、映射；一次只新增当前条目的版本，历史快照不变。
- [x] 运行状态测试，验证角色 `viewer`、`no-publish` 和 `editor` 的模拟行为。

关键断言：

```js
const previous = JSON.stringify(store.items[0].versions);
const other = JSON.stringify(store.items[1]);
saveDraft(store, store.items[0].id, edited);
assert.equal(JSON.stringify(store.items[0].versions), previous);
reviewItem(store, store.items[0].id, 'editor');
assert.equal(publishItem(store, store.items[0].id, 'editor').ok, true);
assert.equal(JSON.stringify(store.items[1]), other);
```

## 任务 3：工作台与功能页面

- [x] 建立五中心导航，未制作模块显示架构范围与“原型未开始”。
- [x] 目录支持名称、同义词、系统词汇搜索，类别和发布/草稿筛选。
- [x] 详情按定义、映射、来源范围、版本展开；已发布内容默认只读，草稿单独编辑。
- [x] 六类编辑器覆盖概念、术语、单位、枚举、时间和指标。枚举项可增删排序；日期边界与固定指标样本可预览。
- [x] 来源与映射可添加、编辑和移除草稿关联，保留目标引用、版本、依据、核对与可用性。
- [x] 发布面板显示内容差异、来源、范围与示例依赖；核对后模拟独立发布。
- [x] 历史版本只读，支持两版对照；被引用条目停用先显示影响，属于模拟专业管理。

## 任务 4：状态与保存

- [x] 提供示例权限、正常/空目录/加载失败/无查看权限情境切换。
- [x] 未保存离开时提示保存、放弃或继续编辑；保存失败可重试。
- [x] 引用不可见或不可用、待核对映射和含义冲突在详情及核对中明确展示。
- [x] 浏览器本地保存原型状态，刷新恢复；重置只清除此原型的专用键。
- [x] 导出本地示例状态，明确其不构成架构确认。

## 任务 5：验证与展示

- [x] Node 状态测试通过。
- [x] Playwright 实际走通：搜索 → 编辑草稿 → 来源/映射核对 → 发布单条 → 历史比较 → 刷新保持。
- [x] 验证单位、枚举、时间和指标编辑及无效输入反馈。
- [x] 验证五中心导航、未制作模块、无结果/错误/权限情境、未保存离开、引用状态、示例重置。
- [x] 验证桌面与窄屏无页面横向溢出、无运行异常、无外部请求。
- [x] 核对 ONTO-01 四功能点覆盖，更新台账为“已验证待展示”，本轮展示后记录“已展示待反馈”。
- [x] 打开本机原型供用户操作；保存截图和验证摘要；停止在首模块，不自动进入 ONTO-02。

本轮不创建 Git 提交。独立发布粒度是已确认架构；上述页面细节和模拟处理待首模块评审反馈。
