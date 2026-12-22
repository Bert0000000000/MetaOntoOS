# 按 Demo 能力补齐正式本体工作台（2026-12-22）

> 状态：本地实现与真实浏览器验证完成；待生产验证。规则、函数、动作仍是声明式定义，不是运行执行器；数据源绑定只保存映射。本文只记录本轮证据，不把本地验收写成生产上线。

## 1. 输入与判定

- Demo `ontology-modeling-demo-v4` 表达平台应具备的建模能力，不是正式路径的运行后端。用户 2026-12-22 明确要求：**Demo 表达的是平台能力，正式平台不足的要根据 Demo 补齐。**
- 独立审计见 [Demo 与正式本体中心交叉差距审计](../research/2026-12-22-demo-platform-cross-audit.md)。它为改造前的基线；例如“属性无约束入口”“动作无契约”“默认内容被投影裁剪”等缺陷在本轮已分别修复。
- 正式路径仍遵守内核唯一权威：所有编辑都进入真实 `OntologyModel` 草稿，经内核校验、保存、发布/版本读回；没有用 Demo 的静态演示数据覆盖正式持久化结果。

## 2. 已补齐的能力

| 能力 | 正式实现 |
| --- | --- |
| 属性约束 | 对象/接口/关系属性支持主键、枚举值、引用目标；前后端同一规则，引用目标可选库内其他对象类型。 |
| 动作契约 | 动作支持实施提供方声明、动作目标、前提条件、期望结果、失败含义、确认要求、补偿说明；参数支持 key/说明/绑定属性/必填。`provider` 是能力声明，`providerId` 仍只指向真实数据源引用，二者不再混写。 |
| 关系语义 | 关系可编辑角色契约、基数、角色引用与关系属性，不再只有简化起终点。 |
| 校验与诊断 | 客户端保存前校验和内核校验一致；校验/保存问题定位到具体字段并给出可执行诊断。接口继承副本保存读回保留 origin，可正确取消实现。 |
| 草稿安全操作 | 删除对象/关系等须明确确认，可取消；当前草稿支持撤销/重做，历史版本仍为钉住修订的只读快照。 |
| 富默认内容 | Demo 的四个领域本体经正式投影写入 `sections.source`。设备运维本体重启后仍有 4 对象类型、2 接口、5 关系类型、2 动作类型、14 规则与函数（12 规则+2 函数）、7 语义口径、4 数据源绑定；对象还保留真实实例数量。旧桥接产物有读取回退，新投影为空时不会复活旧备份。 |
| 布局与宿主 | 宿主提供全屏覆盖层，正式本体工作台铺满 1600×1000 视口且不再被底部会话区挤压；长 key 在窄导航列不破版，历史只读视图保持上下结构。 |
| 保存与读回 | 内核提交已确认后若读回暂时失败，只在有界时间内读回重试，不重发提交，不把已确认提交误报为失败；超限后保持待恢复并允许只读重试。 |
| 总览与定义导出 | 总览统计和成员行由当前真实模型驱动，可进入对应页签/对象；导出为稳定排序的脱敏定义文件，区分已发布、已保存草稿、未保存修改与未持久化草稿，不含实例事实、执行载荷或凭据。 |

主要落点：

- 后端内核契约、投影与校验：`backend/src/ontology-kernel/contracts.ts`、`validation.ts`、`model-projection.ts`、`platform-service.ts`。
- 正式数据与 Demo 投影：`frontend/packages/workbench/src/contracts/ontology.ts`、`frontend/packages/workbench/src/services/ontology-workbench-projection.ts`、`frontend/packages/workbench/src/features/ontology/kernel/studio/demo-bridge.ts`。
- 建模 UI 与状态恢复：`OntologyLifecycleStudio.tsx`、`OntologyModelingPanels.tsx`、`modeling-contracts.ts`、`OntologyStudioCollections.tsx`、`workspace-state.ts`、对应 CSS 与宿主全屏样式。

## 3. 真实环境与验证

环境：Windows 本机固定实例（工作台 `http://127.0.0.1:3103`、业务 API `127.0.0.1:3104`、Neo4j `127.0.0.1:56643`），数据为本地开发内核数据，不是生产环境。

| 验证 | 结果 | 边界 |
| --- | --- | --- |
| 后端内核契约/校验专项 | 新增 11/11 通过，受影响内核测试 92/92；`npm run typecheck --prefix backend` exit 0 | 声明式契约，不证明动作可执行 |
| 后端全量单测/集成 `npm test --prefix backend` | 684 项：654 通过、17 个环境前提失败、13 跳过；失败日志在 `verification/demo-parity-20261222/gates/backend-test.log` | 17 项是未配置专用验收数据库或未开启对应 opt-in 的既有真库/环境用例；本机未完成真库云上验证，不写成全绿 |
| 投影、桥接与建模工作台测试 | `node --test frontend/packages/workbench/tests/*.test.mjs` exit 0：957/957 通过；`npm run typecheck --prefix frontend/packages/workbench` exit 0；`npm run build --prefix frontend` exit 0 | 日志在 `verification/demo-parity-20261222/gates/*-final.log` |
| 宿主与质量门禁 | `npm run typecheck --prefix integrations/dsh-workbench`、build exit 0；`node scripts/quality-gate.mjs` 29/29 通过 | 本地质量门禁不等同远端 CI/生产部署 |
| 宿主全量测试（未全绿） | `npm test --prefix integrations/dsh-workbench` exit 1：709 项中 680 通过、1 失败、28 跳过；失败为 `test/semantic-api-host.test.mjs:140` 的超大 `saveModel` 信封用例，`fetch` 收到 `ECONNRESET` 而非预期 413；单跑同文件仍 36/37 | 本轮 `integrations/dsh-workbench/src` 仅改 `client.tsx` 样式导入，未改 semantic-api 代理；该既有失败未修复，计为未通过，不写成全绿；日志 `verification/demo-parity-20261222/gates/host-tests-final.log` 与 `host-semantic-api-rerun.log` |
| 真实浏览器建模验收 | `integrations/dsh-workbench/scripts/test-ontology-modeling-browser.mjs` 针对修复后的正式实例运行：23/23 通过、`pageErrors=[]`、`consoleErrors=[]`；报告在 `verification/demo-parity-20261222/browser-acceptance-final/report.json` | 覆盖视口全屏、属性主键/枚举/引用目标、动作六项契约与参数绑定、确认/取消/撤销、真实保存与 API 读回、总览跳转、真实文件下载及内容脱敏、刷新无未捕获异常；隔离新建本体，结束后删除子图并核对工作区节点数。非生产验证 |
| 重启后默认内容/全屏检查 | 设备运维本体重启前后同一运行版本；真实页面出现 Demo 的 4/2/5/2/14/7/4 统计，1600×1000 全屏；证据 `verification/demo-parity-20261222/screenshots/after-restart-*.png` | P1/P2 的人工观感或未实现范围见下节，不宣称像素级 1:1 |

## 4. 边界与尚未宣称完成的部分

1. **共同产品边界**：规则显示“已定义·未执行”，函数仅保存表达式，动作保存业务契约；没有在正式内核里运行规则、动作或函数，也不能据此声称已写回业务系统。数据源绑定只声明来源、字段映射与覆盖率，不执行同步。
2. **默认富内容只在本地固定开发实例验证**：其它环境已有旧投影会读取回退，但本次没有迁移生产库、发布生产、写入线上默认内容。
3. **视觉与体验并非逐像素复刻**：结构、统计、字段与交互已经对齐真实能力，但字体、配图、演示引导、动效以及所有细节仍可能和 Demo 不完全相同。本轮优先解决数据完整性与可编辑性，不以伪造截图或 mock 数据填补。
4. **未完成生产验证**：远端 CI（含真库、浏览器、工作流校验）与生产环境未由本轮执行；提交本地 `main` 后仍以远端同 SHA CI 为发布前提。
5. **目录性能未做结构性优化**：当前在含 345+ 本体的本地目录中实测单次进入约产生 230 次详情 GET，存在读放大与较长“正在读取结构…”占位时间；最终回归未出现 429，现有限流/退避保留。本轮未引入目录缓存或分页摘要改造，后续应单列设计并验证。
