# AI 团队读取、任务与评测状态验证

日期：2026-10-14。范围：实施计划 Task 2，静态交互原型的运行状态模块。测试使用自包含固定 JSON，未连接实际模型、资料源、MCP、A2A 或 dsh，未执行能力包代码。此报告不证明真实宿主、企业授权或业务执行通过。

## 本轮文件

- `docs/prototypes/assets/ai-runtime.js`：UMD / CommonJS `AIRuntime.dispatch`、`AIRuntime.resolveTeam`。
- `docs/prototypes/tests/ai-runtime.test.cjs`：44 个运行状态测试；只依赖运行模块与 Node 标准库，不导入资源模块的实现。
- 本报告。没有暂存、提交、切换 checkout 或重启服务。

## 接口与状态结果

`dispatch(state, action, payload, context)` 返回 `{ok,state,message,id?,details?}`。只读、保存失败、非法输入、权限或依赖核对失败均返回原状态对象，原 revision 不变；成功操作生成深拷贝并使 revision 增加 1。

`resolveTeam(state,teamId,context)` 返回 `{ok,status,source,readStatus,members,issues,snapshot}`，本身不改状态。只按请求版本的 `history.config` 或匹配当前版本的 `published` 解析；显式版本不存在时不使用草稿或别的版本。拒绝读取时返回空成员和 `snapshot:null`。

`runtime-load` 记录一次模拟读取尝试。接受并保存回执的 `ok:true` 与回执的 `status:'active'|'partial'|'failed'` 分列；部分或全部失败不是装载成功。回执包含 `sourceKind:'local-prototype-config'` 和来源、读取、兼容、应用、摘要、内容阶段。成员包含各自员工版本、指令、模型、知识、方法、工具、身份及对象范围。SKILL 的摘要发现与完整内容装载各有状态、相对资源定位和固定文件内容。失败成员 `hostCreated:false`、宿主成员 / 会话 ID 为 null；仅保留计划关联，阶段显示未创建。

团队支持草稿维护、发布、启停和引用阻止删除。任务支持委托、依赖指派 / 领取、成员消息、等待 / 补充、中断 / 恢复、失败、新尝试、部分汇总、人工核对与取消。恢复保留原采用版本；新尝试重新明确采用配置并关联旧尝试。智能产出、源业务引用及业务状态分别保存，取消没有业务回滚。

评测支持评测集 / 样本 / 来源 / 参考与规则维护，知识、模型、SKILL、员工与团队五类目标，以及依赖和输入的深拷贝快照。评分标识为 `actual-rule`（固定示例输出的本地规则判定）、`simulated-model`（固定模型模拟评分）和 `human`（待人工核对）。没有参考的样本不计通过。严格比较要求相同评测集版本、样本输入 / 参考 / 来源、评分规则及目标类型；条件不同时只并列显示。

## RED → GREEN 证据

| 检查 | 实际结果 |
| --- | --- |
| 初次 `node --test docs/prototypes/tests/ai-runtime.test.cjs` | exit 1，运行模块缺失 |
| API 骨架后 `node --test --test-name-pattern 'two members' docs/prototypes/tests/ai-runtime.test.cjs` | exit 1，明确成员装载行为断言 `false !== true` |
| 任务 / 评测行为选择运行 | exit 1，尚不支持 `task-create` / `evaluation-run`；之后实现相应行为 |
| 当前来源移除 / 范围撤销、工具 / 宿主能力撤销、共享 scopes 回归 | 新增测试先出现 3 个预期失败；修复授权检查入口后通过 |
| 当前工具契约变化、宿主版本 / 范围变化、独立 SKILL 评测工具权限 | 新增测试先出现预期失败；修复后通过 |
| `node --test docs/prototypes/tests/ai-runtime.test.cjs` | **44 passed / 0 failed，exit 0** |
| `node --check docs/prototypes/assets/ai-runtime.js` | exit 0 |

测试覆盖两名员工资源差异、明确缺失版本、摘要 / 全文区分、内容缺失 / 不兼容 / 部分装载、未应用配置、宿主能力、身份与工具约束、源权限及契约撤销、版本快照、团队引用保护、前置任务与领取冲突、失败恢复、业务关联、五类评测、评分性质、无参考样本、比较条件、只读与不可变失败状态。

## 实际 createDemo 联合核对

独立 Node 核对脚本通过 `AIResources.createDemo()` 及两个实际模块运行；该脚本不是运行模块测试的 fixture 来源。结果：

- `team-analysis` 读取 / 装载为 `active`；分析员工采用 `model-external`，核对员工采用 `model-internal`，执行身份分别保留。
- 两名成员 `skill-evidence@1` 均分别记录摘要发现及完整内容装载；`partial` 场景第二名成员未创建宿主成员 / 会话。
- 团队任务完成分析前置子任务、成员消息、等待、补充、恢复、核对子任务、汇总和人工核对后为 `completed`；业务状态仍为 `unknown`。
- `eval-evidence` 对知识、模型、SKILL、员工和团队均可生成固定报告；同条件模型报告可比较。有参考 1 项规则通过，无参考 1 项待人工核对，人工评分均未伪造。
- 各次生成状态经 `AIResources.validateState()` 核对为 `{ok:true}`；浏览器 VM 中 UMD 导出 `AIRuntime` 可用。

资源模块正由独立任务完善，联合测试数量随其新增测试变化。此报告的运行模块通过数以本文件上列 44 项独立命令为准；最终联合与浏览器验收由主任务复跑并登记。

## 本轮代码指纹

```text
ai-runtime.js       SHA256 FBA81B9CAE8D9386269C218CF844176127819473433F295C390DFE41D40B668F
ai-runtime.test.cjs  SHA256 5562C07CAEB99E23170C8B8FD3DC9EB473A18A30B4F936DD0203A47035A7CA40
```

实际模型结果、网络时延 / 用量、真实权限和跨宿主兼容仍未验证；所有此类值在状态中标为模拟。UI、存储、多标签和浏览器证据由实施计划 Task 3 / 4 负责，不能由本轮状态测试数量推定 49 个功能点验收通过。

## 2026-10-15 主任务最终整合

独立复核发现 SKILL 草稿升级后包内旧 `resourceBase` 可能仍指 v1。I02 先验证新版内容却得到旧定位而失败，随后将相对资源位置统一按本次明确采用的技能 ID / version 生成。I02 复跑通过：分析员工采用 `ai-resource://skill-evidence@2/` 与 v2 包内容，核对员工仍采用 v1，原装载回执不变。上方运行代码指纹已更新为该修正后的当前文件。

最终 59 项资源、44 项运行和 4 项真实种子集成合计 107/107 通过。26 组 AI 浏览器和 5 组相关回归通过，见[总验收](README.md)；没有用此结果推定实际 dsh 消费或正式业务集成。
