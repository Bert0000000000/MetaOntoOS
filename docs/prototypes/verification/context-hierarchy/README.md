# 父子组织、上下游链路与实体计数验收

本轮状态测试 **83/83 通过**（57 项本体 + 26 项语义）；新增交互验收 **17/17 通过**，同一份实现的一次完整工作台回归 **40/40 通过**。两份报告中浏览器控制台、页面异常、资源失败、外部请求均为 0，验收前后源码散列一致。原 `verification/workbench` 的 40 组与 `round-34` 报告和截图通过散列比对保持原样。

- [新增 17 组报告](report.json)：默认父子组织、子对象新建、改父、根对象、循环阻断、父删除依赖、收起与搜索祖先、关系可达链路、鼠标/键盘选择、关系方向与端点修改、循环节点去重、多源统一标识计数、发布口径、数量未知/零/部分返回、属性 CRUD、未触碰编辑关闭、未保存放弃、五中心与手机回归。
- [完整 40 组回归报告](baseline-regression/report.json)：原有工作台的定义、语义、来源绑定、规则、编排、例外、查询、版本、权限、保存及移动交互。
- [桌面工作台](desktop.png)：业务事项、其子对象与同一对象上下游关系、实体数量。
- [展开上下游链路](lineage.png)：业务伙伴经业务事项传递到业务资源，连接来自实际关系定义。
- [手机工作台](mobile.png)：390px 宽度的对象树、工作区及上下游上下文。

父子关系仅表示组织层级，本轮没有设计属性或动作继承。图中的上下游由业务关系定义产生，与父子组织分开维护。实体数量按最新已发布绑定所返回的统一标识去重，仅统计选中对象；父对象不累计子对象。

计数与身份缺口的隔离场景通过固定模拟存储构造，再由真实页面读取。示例三来源各有同一统一标识时显示 1；有效空记录集合显示 0；非空记录无法形成统一标识、全部来源不可用、未发布或缺少发布绑定时显示未知；部分来源或标识缺口显示已获取数量并明确范围不完整。来源情境的刷新检查包含先保存定义，未要求单纯切换演示情境立即持久化。

所有数据、授权、核对、发布和来源能力均为本地模拟，没有访问真实企业系统。组合场景通过不代表架构全部功能获得用户验收。

从项目根目录复现新增验收：

```powershell
& 'C:\Program Files\nodejs\node.exe' docs/prototypes/tests/ontology-context-browser.cjs
```

需要独立保存一次完整回归时：

```powershell
$env:WORKBENCH_OUTPUT_DIR='verification/context-hierarchy/baseline-regression'
& 'C:\Program Files\nodejs\node.exe' docs/prototypes/tests/ontology-workbench-browser.cjs
```

两个脚本均自行启动临时 loopback HTTP 服务、使用隔离浏览器上下文、阻断外部请求并在结束后关闭服务与浏览器。截图关闭动画，以稳定状态作为验收证据。

本轮父子组织方向已由用户确认，见 [ADR 0012](../../../adr/0012-ontology-object-hierarchy.md)。完整 45 项原型覆盖与用户最终确认仍分别记于 [状态台账](../../status.md)。

## 新增路径编号

| 编号 | 实际验收路径 | 结果 |
| --- | --- | --- |
| H01 | default organization tree and selected object path expose parent child structure | 通过 |
| H02 | create child organizes without copying parent properties actions or semantic links | 通过 |
| H03 | parent changes rebuild tree and root path while excluding self and descendants | 通过 |
| H04 | defensive cyclic parent validation refuses a manipulated parent selection without writing model | 通过 |
| H05 | parent deletion blocks child dependency and permits explicit child then parent deletion | 通过 |
| H06 | collapse search ancestor reveal and lineage selection expand the same object branch | 通过 |
| H07 | transitive upstream downstream nodes mouse keyboard and expanded graph update one object context | 通过 |
| H08 | relation direction endpoint and deletion synchronize lineage independently from organizational parent | 通过 |
| H09 | three source records deduplicate to one entity and parent excludes child totals | 通过 |
| H10 | known zero missing published definition and missing binding have different result states | 通过 |
| H11 | latest published bindings control entity scope and new release does not accumulate historical totals | 通过 |
| H12 | nonempty source rows without identity remain unknown while a partial identity gap marks known totals incomplete | 通过 |
| H13 | partial and all unavailable sources distinguish incomplete known count from unknown and persist after refresh | 通过 |
| H14 | property CRUD on child updates only child while parent and published snapshot remain unchanged | 通过 |
| H15 | untouched root parent and child editors close cleanly while changed parent requires explicit discard | 通过 |
| H16 | five center navigation object tabs and read only child action remain coherent | 通过 |
| H17 | mobile tree context selection expanded lineage and parent editor remain within viewport | 通过 |
