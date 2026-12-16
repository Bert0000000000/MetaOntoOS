# MetaOntoOS 缺陷台账与防复发登记

> 用途：把已经发生过的缺陷固定成可复查、可回归的条目。**没有可自动执行的回归检查（测试用例或 quality-gate 规则）的缺陷不得关闭**，这条由 `scripts/quality-gate.mjs` 的 `QA-01` 机械校验。
> 机制说明见 [防复发机制](recurrence-prevention.md)。首批条目来自：Prism 产品审核（2026-12-02）、11-27 腾讯云生产交叉验收（PROD-01/P1-04/P1-01/PROD-02/LB-02）、12-02 dress rehearsal（P0-A/P0-B/P0-C）。
> 状态字典：`未修复`（阻断，有红证据）／`已修复待生产验证`（本地回归绿，生产未复跑）／`已关闭`（生产复跑绿 + 回归检查入 CI）／`搁置`（记录原因）。
> 证据纪律：**skip、环境守卫跳过、未配置真库都不算通过**；判定以实际命令输出为准。

## 缺陷台账

| 编号 | 级别 | 现象 | 根因 | 修复 | 防复发检查（命令） | 负责人 | 状态 | 日期 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| P0-1 | P0 演示阻断 | 本地生效版本 `snapshot-5` 上物料/库存/供应商实例均为 0；页面“已发布 v1.0”点开是空的；绑定在 `local-ontology@23.1` 的 F5 语义物料服务却能读到 135 行 | 数据实例与语义服务绑定在历史版本 23.1，整模型 active 未携带已物化实例；published 读取历史上还会回落到内部草稿（与 LB-02 同源） | 未修复。按「demo workspace + 整模型发布」方案处理：克隆最完整模型为新 draft → `publishModel`，禁止直改 Cypher active 指针；规格见 `docs/discussions/2026-12-02-demo-workspace-seed-spec.md`（Prism）与 Atlas 技术方案 B0a | `node scripts/demo-gate.mjs --only consistency`（2026-12-02 实测 FAIL：C4 语义服务绑定 23.1 ≠ 生效 snapshot-5；C6 物料/库存/供应商均 = 0） | Keel + Vector | 未修复 | 2026-12-02 |
| P0-2 | P0 演示阻断 | 五中心首屏被 QA 数据占据：业务对象 1,224 条 `TARGET-R7BIG`/`FILLER-R7BIG`/`ZZ-VERIFY`；版本列表 9 个含 `auto-23`、`r3-97-probe`；数据服务 15 个中约 13 个测试或停用；共享配置 17 个 `C8 …@example.test` 成员与 `ZZ-BLACKBOX-用户组`；AI 中心含 `ZZ-BLACKBOX-测试员工`、`F4 验收员工` | 没有独立演示工作区、种子与重置；QA 验收数据与业务数据共用同一工作区，列表排序与默认视图没有隔离 | 未修复。落地「demo workspace + seed/reset + 清洁度门禁」：门禁脚本已就绪（本条目即其被测对象），seed/reset 规格见 Prism 交付 | `node scripts/demo-gate.mjs --only cleanliness`（2026-12-02 实测 FAIL：12 个采集项中 10 项命中阻断标记，覆盖全部五中心与版本列表） | Vector + Forge + Sentinel | 未修复 | 2026-12-02 |
| P0-3 | P0 演示阻断 | 应用中心只有 1 个「验收应用-合作伙伴状态」，正式动作仅「维护业务伙伴基本信息」v1.0/v1.1；采购/库存/供应商没有动作、表单、流程或应用；10 条提案全是 partner v1.1 | 应用中心按单次验收场景建了 1 条样例，没有按业务主线补动作、表单、流程与执行策略 | 未修复。演示前补 ≥2 个真实业务动作 + 1 个应用（库存调整、供应商状态变更），并归档「验收应用」重命名 | `node scripts/demo-gate.mjs --only applications`（实测 FAIL：已发布应用 1 个 < 3）+ `npm run test:db --prefix backend`（CI 以一次性库 + `METAONTOOS_ACCEPTANCE_MUTATIONS=true` 执行，含 `tests/application.test.ts`；本地未配一次性库时该用例直接失败，**不算通过**） | Forge + Keel + Nova | 未修复 | 2026-12-02 |
| P0-A | P0 演示阻断（dress） | 发布 1.0→1.1 后 active `snapshot-8` 上物料/库存/供应商查询全部 0 条（1.0 仍有 24/48/8）；业务对象页显示“共 0 项”；数据服务仍 pin 1.0，出现 active 1.1 / 数据 0 / 服务 1.0 三方不一致 | 发布只移动了模型定义 active，实例物化仍在 1.0；published 读取按 release version 过滤，未按“实例对象级存活 + 发布数据面”解析（Atlas §8 评审） | 未修复。Option A：业务对象页切 `/ontology-api/objects/query` mode=published + release version，契约区分 `page.model`（发布版本）与 `item.model`/`provenance`（物化版本）；禁止用页面特判或改内核实例语义绕过 | 发布后立刻 `node scripts/demo-gate.mjs --only publish --expect "物料=24,库存=48,供应商=8"`（0 即 FAIL；本轮 dress 已实测 0/0/0，门禁用同形 fixture 实测 FAIL） | Keel + Nova | 未修复 | 2026-12-02 |
| P0-B | P1 演示阻断（dress） | planner 确认 P1 后，warehouse 打开同一提案“显式执行已确认提案”为 disabled，提示“须由实际确认此提案的账号执行或补偿”；只有 planner 自确认自执行才成功 | provider 合同要求“实际确认账号执行或补偿”，与 runbook“planner 发起、warehouse 确认执行”的角色分工冲突 | 未修复（不改契约）。runbook v2 已改为同一账号确认+执行，保留“planner 发起、仓库确认”的讲解；warehouse 确认权限**仍未实测**，dress v3 必须覆盖 | `npm run test:db --prefix backend`（含 `tests/application.test.ts` 的同账号确认/执行语义；需一次性库 + `METAONTOOS_ACCEPTANCE_MUTATIONS=true`）+ dress v3 步骤证据 | Prism（runbook）+ Forge（dress 覆盖） | 未修复 | 2026-12-02 |
| P0-C | P0 演示阻断（dress） | 提案执行回执成功（“实际更新 1 条”，回执 `1ce3759f…`），但 `INV-0003` 读回仍是可用库存 20、对象修订 1；`revision=2` 404；没有 25 | action 写入内核平台记录，语义数据读仍取来源绑定；`PostgresPlatformStateReader` overlay 未叠加，且缺 identity/platform schema 指纹（Atlas §8） | 未修复。Option A：平台状态 overlay 加 schema/identity 指纹、类型/精度匹配、掩码字段不覆盖、历史修订不叠加；读回 25 与回执 ID 同数据面 | `npm run test:db --prefix backend`（真实 PG/RLS 覆盖；overlay 定点用例落地后替换为该用例）+ 浏览器读回 25 用例 | Keel + Nova | 未修复 | 2026-12-02 |
| UI-SEM-01 | P1 演示语义 | 发布工具栏三个「发布」并列（发布校验/发布版本/发布对象版本）；对象发布弹窗同时说“只发布当前对象版本”和“组合成新的整模型快照”；dress v3 点「发布版本」后 release 数据面仍是 v1.0 | 前端未区分整模型发布与对象发布，入口文案自相矛盾；演示者需现场三选一 | 未修复。Pixel §10 口径：发布校验→校验当前草稿、发布版本→发布整模型、发布对象版本→发布「物料」对象版本；一屏一个 primary；验收只走「发布对象版本」 | `node scripts/demo-gate.mjs --base http://127.0.0.1:3107 --only publish --expect "物料=24,库存=48,供应商=8"`（发布后跑；另以 release 页 1.1 + 24/48/8 断言） | Forge + Pixel | 未修复 | 2026-12-02 |
| GATE-01 | P1 验收工具 | `demo-gate` 仍校验旧语义实例面：发布 1.1 后 C3/C4/C6 误报 FAIL，只能退回 1.0 基线才绿 | gate 采集/断言未迁到 release 数据面；发布后缺“30 秒读回 24/48/8”的独立断言 | 未修复。Forge 改 `scripts/demo-gate.mjs`：按每个 formal release 调 `objects/query mode=published`，断言 24/48/8 + 发布后 30 秒读回；**保留 1.0 基线检查**，不允许只跑基线绕过 | `node --test scripts/tests/demo-gate.test.mjs`（先红后绿：1.1 发布态不误报、1.0 基线仍守 24/48/8） | Forge | 未修复 | 2026-12-02 |
| UI-PERM-01 | P1 界面权限 | viewer 只读身份仍能看到并点开「添加数据」上传弹窗（顶部按钮始终渲染；DataPage/DataSourceManager 只禁用不隐藏）；服务端最后才拒 | 前端入口未接权限信号；不能长期靠 `demo-viewer` 名单 | 未修复。Nova 最小改法：client.tsx 传 `canWriteData`，viewer 隐藏添加数据/上传与登记/上传文件/添加业务连接与写动作；服务端拦截保留为第二道 | `node scripts/demo-gate.mjs --base http://127.0.0.1:3107`（当前不覆盖 UI 入口；dress v3 浏览器脚本补断言：viewer 无入口 + 直连上传 API 仍 403） | Nova + Forge | 未修复 | 2026-12-02 |
| VERS-01 | P1 演示清洁度 | 3107 版本目录实测残留 `1.1-source` 草稿 + `snapshot-8`/`snapshot-9`/`snapshot-10` 三个非 active 已发布版本；Forge 在 `466e13eb` 时“只剩 1.0”的结论已过期；客户版本页会看到 snapshot-10 | 发布/截图/重演测试产生的内核版本未随 reset 清理；demo-gate 只扫名称标记，不校验版本目录集合 | 未修复。dress v5 前 demo-only reset/seed 清到 active 1.0（+ 正式发布版本），并把“版本目录集合”加进 demo-gate 断言 | `node scripts/demo-gate.mjs --base http://127.0.0.1:3107`（需新增版本集合断言；当前人工核对 kernel models 目录） | Forge + Prism | 未修复 | 2026-12-03 |
| MASK-01 | P0 安全口径 | 掩码信号不是后端权威：`maskObjectQueryResult` 只删字段、不返回 `hiddenFields`，前端靠「定义字段 − 返回字段」推断；且 `?.length` 让 `[]` 与“无信号”不可分，定义侧被裁时 viewer 会显示“全部可见”，admin 也可能误报掩码 | 掩码是安全控制，不能靠客户端集合差推断；契约字段已存在但后端未挂回响应 | 未修复（Forge 进行中）：`repository.ts` 始终返回 `hiddenFields`（admin `[]`、viewer 含安全库存）；前端 `Array.isArray` 三态（`[]`=全部可见、非空=🔒、缺失=中性重试文案且不得出现“全部可见”）；补 3 条后端 + 4 条前端回归（含 `fields=15 全返回 + hiddenFields=[safety]` 真权威分支用例） | `node scripts/demo-mask-check.mjs --base http://127.0.0.1:3107 --credentials <identity-credentials.json>`（MASK-01..07）+ `node --test frontend/packages/workbench/tests/*.test.mjs` | Keel + Forge + Nova | 未修复 | 2026-12-03 |
| BOM-01 | P2 数据可用性（既有） | 演示环境 `object-poc-bom@1.0` 对象查询返回 422 `BOUND_FIELD_MISSING`（来源缺少映射字段）；业务对象 BOM 页签显示“来源缺少映射字段。技术详情”；dress 期间确认，非 Option A 引入 | BOM 来源绑定的字段映射缺列，读取器按“不许把不完整结果显示成完整”拒绝整批读取 | 未修复（不阻塞演示主线）。演示不打开 BOM；修复需补 BOM 来源映射或在数据质量页暴露缺失字段清单后重新登记 | 浏览器：`node scripts/demo-gate.mjs --base http://127.0.0.1:3107` 不覆盖该对象，需在 E2E 脚本里断言 BOM 422 仍为可解释错误；后端：`npm run test:db --prefix backend`（含 `bound-data.test.ts` 的 `BOUND_FIELD_MISSING` 用例） | Keel | 未修复 | 2026-12-02 |
| PROD-01 | P1 生产阻断 | 生产 `GET /ontology-api/modeling/registration-context` → 503 `MODEL_HEAD_UNAVAILABLE`；首页“active 本体模型暂不可用”；业务对象 0 条；`apps/list` 404 `MODEL_NOT_ACTIVE`；`proposals/list` 403 `APPLICATION_POLICY_UNAVAILABLE` | 生产 active 指针缺失（11-27 同 SHA 交叉验收确认）；空 active 下 `activateModel` 必报 `MODEL_NOT_ACTIVE`，`publishModel` 对已发布版本只返回 `already`，指针不会自己恢复 | 未修复（方案待生产写授权 + 维护窗口，Atlas B0a）。本地同 SHA `registration-context` 200，属生产状态问题而非代码问题；**不得用直改 Cypher 指针绕过发布路径** | 生产只读：`METAONTOOS_SESSION_COOKIE='metaontoos_session=…' node scripts/demo-gate.mjs --base https://<生产域名> --prefix /metaontoos-platform --only consistency`；本地单测：`npx tsx --test backend/tests/ontology-kernel-model-reader.test.ts`（实测 6/6，含缺失 active 指针显式失败） | Keel（方案 Atlas） | 未修复 | 2026-12-02 |
| P1-04 | P1 全站可用性 | 16 并发请求线性增长 3,740ms；受控 `FOR SHARE` 等 `FOR UPDATE` 2,953ms；出现 57014 → 503；所有业务请求经身份解析串行化 | `identity.resolve` 在 `workspaces` 行 `FOR UPDATE`，并在锁内调用 Auth `/auth/v1/user`，网络往返持锁 | 已修复（本地 main）：身份读取改 `readOnly` 只读事务（`accessMode:'read only'`，不锁 workspace 行），写事务才 `FOR UPDATE`，provider 调用在事务外 | `npx tsx --test backend/tests/identity.test.ts`（2026-12-02 实测 28/28 通过，含「concurrent resolutions do not serialize on the workspace lock」） | Keel | 已修复待生产验证 | 2026-12-02 |
| P1-01 | P1 数据正确性 | 语义数据服务固定扫描 1,000 行；无过滤时 total 用全量、有过滤时用截断结果冒充全量；第 11 页起 422 且不标 truncated | `data/repository.ts` 固定 `limit:1000`，`total/totalPages/loaded/truncated` 口径不一致 | 已修复（本地 main）：新增 `loaded`/`truncated`，超扫描窗口返回 `SEMANTIC_SCAN_LIMIT`，与 `SERVICE_PAGE_OUT_OF_RANGE` 分开 | `npx tsx --test backend/tests/semantic-service-scan.test.ts backend/tests/data-service-pagination.test.ts`（实测 22/22 通过） | Keel | 已修复待生产验证 | 2026-12-02 |
| PROD-02 | P1 数据正确性 | 生产 633 行库存 `avg(property-inventory-available-qty)` → 422 `QUERY_DECIMAL_OVERFLOW`；sum/min+max/count 正常 | `divideDecimal` 固定按 `coefficient × 10^100` 放大，超过 `sumDigits`（110）预算 | 已修复（本地 main）：按实际 scale 做十进制除法，只在整数部分超预算时报 `QUERY_DECIMAL_OVERFLOW` | `npx tsx --test backend/tests/object-query-decimal.test.ts`（实测 8/8 通过，含「inventory avg over large raw values returns an exact decimal instead of a 422 overflow」） | Keel | 已修复待生产验证 | 2026-12-02 |
| LB-02 | P2 数据读取 | published 对象查询 422（partner published 4/4）；`snapshot-5` 独有的正式发布读不到；draft 查询正常 | `kernelModel()` 优先 `internalDraft()`，`bound-data` 在草稿上找 `formalObjectReleases` | 已修复（本地 main，#94）：published 路径只读 active published record，缺失报 `MODEL_NOT_ACTIVE`，不回落到草稿或冻结快照 | `npx tsx --test backend/tests/ontology-published-read.test.ts`（实测 5/5 通过，含「published never falls back to the draft head」） | Keel | 已修复待生产验证 | 2026-12-02 |

| LIFE-07 | P1 生命周期 | 已保存的用户版本草稿在选择 active 发布版本的 landing 卡片中不可见；用户只能从"已知版本"入口重新打开，实际无法从本体列表发现/恢复草稿 | `typeDirectoryRows` 每个 modelId 只保留 rank 最高的一行，同类型的 draft 被隐藏；摘要也只统计 draft-only 行 | 已修复（本地 main，c605ff70）：行保留 `draftVersion/draftRevision`，卡片显示"已保存草稿"并提供"打开草稿"；摘要按含草稿类型计数；新增 active+draft 混合卡片回归 | `node --test frontend/packages/workbench/tests/model-workspace-components.test.mjs` | Lead | 已修复待生产验证 | 2026-12-15 |

| KERNEL-01 | P0 数据完整性 | 对象/关系键按 workspace 级 ID 存储；不同类型复用同一 ID 时，后写会覆盖旧记录并静默改写 typeId，导致类型归属、ACL 与数据面漂移 | Neo4j store 的 object/relation key 只含 workspace+业务 ID；`putObject/putRelation` 未核对既有记录 typeId | 已修复（本地 main，fbb794b4）：同一事务先读既有记录，typeId 不同返回 `OBJECT_TYPE_CONFLICT`/`RELATION_TYPE_CONFLICT`，不追加 revision 或 marker；完整 `(workspaceId,typeId,objectId)` 迁移仍待后续 | `npx tsx --test backend/tests/ontology-kernel-service.test.ts` | Lead | 已修复待生产验证 | 2026-12-15 |

| LIFE-06 | P0 数据完整性 | 类型发布删除仍有实例的对象类型或属性时可以直接成功；旧对象值失去可读定义，消费方无迁移阻断 | `publishModel` 只做结构校验，没有按 typeId 扫描已有实例；`publishModelVersion` 直发端点还绕过平台命令守卫 | 已修复（本地 main，7622b123）：canonical 类型发布前扫描所有版本实例；删除仍有实例的对象类型/属性/关系类型返回 `PUBLISH_TYPE_IN_USE`/`PUBLISH_PROPERTY_IN_USE`/`PUBLISH_RELATION_TYPE_IN_USE`，扫描超限返回 `PUBLISH_DATA_SCAN_TRUNCATED`；两个发布入口均接入。映射运行、应用动作、数据服务等消费者影响仍待完整 L-06 | `npx tsx --test backend/tests/ontology-type-publish-guard.test.ts backend/tests/ontology-kernel-platform-service.test.ts` | Lead | 已修复待生产验证 | 2026-12-15 |

| LIFE-03 | P0 发布权威 | `publishModelVersion` 直发端点只检查目标存在/已发布，不核对草稿 `publishBase`；旧草稿可经该端点把 active 指针移回旧版本 | 直发端点直接调用 kernel.execute，未复用公开命令路径的发布基线检查 | 已修复（本地 main，92b34d32）：抽取 `verifyTypePublishBaseline`，canonical 草稿缺基线返回 `PUBLISH_BASE_REQUIRED`，基线不匹配返回 `PUBLISH_BASE_CONFLICT`；公开命令与直发端点共用 | `npx tsx --test backend/tests/ontology-kernel-platform-service.test.ts` | Lead | 已修复待生产验证 | 2026-12-15 |

| UI-GRAPH-01 | P1 UI 可读性 | 本体图谱将所有 >9 字符对象名截成 8 字+省略号，正常十字业务名「农业·农场 0010」也显示为「农业·农场 00…」；副标题「1 / 1 类 · 0 关系」与关系定义数读成矛盾 | 节点标题硬编码 `slice(0,8)`；计数文案混用类型/关系量词 | 已修复（本地 main，f50c0b7c）：`schemaNodeTitle` 允许 ≤13 字完整显示，仅超长才截断；副标题改为「显示 N / 共 M 个对象类型 · K 条关系」；保留完整 title/aria | `node --test frontend/packages/workbench/tests/ontology-graph-labels.test.mjs` | Lead | 已修复待生产验证 | 2026-12-15 |

| UI-SIDEBAR-01 | P1 UI 密度 | 单对象 canonical 类型仍渲染 230px 对象树/搜索侧栏，定义区被压缩；草稿箱入口只存在于该侧栏 | 单类型模型仍沿用多对象三栏布局；draft inbox 归属 ObjectDirectoryPage | 已改（本地 main，032f007e）：草稿箱移至工作台 header；≤1 对象时桌面隐藏对象树并改单列网格，多对象仍保留；组件回归通过；本地真实浏览器实测定义区 1023px、侧栏隐藏、header 草稿箱可打开 | `node --test frontend/packages/workbench/tests/model-workspace-editor.test.mjs` | Lead | 已修复待生产验证 | 2026-12-16 |

| LIFE-05 | P1 内部草稿边界 | `publishModelVersion` 直发端点不检查版本前缀，可把 `auto-*` 内部工作副本作为用户版本发布 | 直发端点绕过公开 `command(publishModel)` 的保留前缀守卫 | 已修复（本地 main，b4875928）：直发端点在读取 store 前拒绝 `auto-*`，返回 409 `RESERVED_INTERNAL_VERSION` | `npx tsx --test backend/tests/ontology-kernel-platform-service.test.ts` | Lead | 已修复待生产验证 | 2026-12-16 |
| LIFE-02-KERNEL | P1 关系生命周期 | 内核 `validateRelation` 要求参与对象与关系同 model/version，角色明确允许的跨类型、跨版本 canonical 对象也被 `MODEL_MISMATCH` 拒绝；关系基数按版本而非类型统计 | canonical 对象（modelId===typeId）只校验角色 typeId 白名单；legacy 共享库仍要求完整 digest；`maxRelationsPerObject` 按 modelId+typeId 跨版本计数。仅内核切片，工作台表单/投影与消费者尚未闭环 | 已修复（本地 main，5cea0fa3）：服务 15/15、内核平台 143/143、domain+service 25/25；新增跨类型成功、错误端点类型、alpha@2 引用 alpha@1 对象回归 | `npx tsx --test backend/tests/ontology-kernel-service.test.ts` | Lead | 已修复待生产验证 | 2026-12-16 |
| KERNEL-01-UI | P1 错误可操作性 | 对象/关系试图改写类型或模型归属被后端拒绝后，前端仅显示“本体操作未完成”加英文错误码，用户不知道恢复方法 | `model-messages.ts` 缺少 `OBJECT_TYPE_CONFLICT` / `RELATION_TYPE_CONFLICT` 业务映射 | 已修复（本地 main，3e4817ff）：两条错误显示已登记为另一类型/另一模型、不能改写归属、恢复原定义或更换标识；L-01 完整键迁移仍待处理 | `node --test frontend/packages/workbench/tests/model-workspace-components.test.mjs` | Lead | 已修复待生产验证 | 2026-12-16 |
| LIFE-02-WORKBENCH | P1 关系生命周期 | 工作台关系表单的起点/终点只能选当前工作模型的对象，跨类型 canonical 关系虽经内核允许仍无法从 UI 定义；工作台合成把多角色关系合同压平成固定 from/to 两角色，保存后会丢失允许类型或基数边界。L-02 的页面/路径/数据服务消费闭环仍未完成 | `definitionFields` 端点选项只取 `model.working.objects`；`synthesizeWorkbenchModel` 不保存 typed `roles`，`relationType()` 每次重造简化角色 | 已修复（本地 main，41d09749）：关系端点并入已发布类型目录其他对象（标注“其他类型”）；客户端 `roleContract` 深拷贝并校验保留/恢复角色，端点或基数改变/合同畸形才回退；新增跨类型表单、合同往返、修改端点清除旧合同回归，真实页面保存/重开 1.2 已核对 | `node --test frontend/packages/workbench/tests/model-workspace-editor.test.mjs frontend/packages/workbench/tests/ontology-workbench-projection.test.mjs` | Lead | 已修复待生产验证 | 2026-12-16 |
| LIFE-08 | P1 保存确认 | 规范类型从已发布版本创建下一版本首次保存后，内核已落盘且页面已读回新 revision，前端却报“已提交修订的本体版本标识、状态或摘要不一致。”并冻结为“读回待恢复”，诱导重试 | F-11 后服务端首次保存自动写入 `sections.publishBase={version,revision,digest}`；`workspace-state.ts` 仍用原始提交 payload 的 canonical digest 对比服务端回读 digest，把服务端拥有的基线当作内容被替换 | 已修复（本地 main，4606fcb6）：`acknowledgedSaveDigest` 仅在规范单对象且服务端基线为闭合严格形状时纳入该基线再算摘要；内容替换/畸形基线仍冻结报错；3 条回归（接受、拒绝替换/畸形、非规范模型不豁免），干净重建后真实页面重开已保存草稿正常 | `node --test frontend/packages/workbench/tests/model-workspace-state.test.mjs` | Lead | 已修复待生产验证 | 2026-12-16 |

## 每轮验收必须复跑的回归集

```bash
# 1) 演示清洁度 + 版本一致性（需要本地固定实例；生产用 --base 指向腾讯云）
#    发布 1.1 之后必须立刻再跑一次：C6 三对象 >0 才算发布没把数据读断
node scripts/demo-gate.mjs

# 1b) 发布后数据可用性（发布 1.1 后立刻跑；任何一项 0 即 FAIL）
node scripts/demo-gate.mjs --only publish --expect "物料=24,库存=48,供应商=8"

# 2) 四条已修复缺陷的定点回归（纯单测，无库也可跑）
npx tsx --test backend/tests/ontology-published-read.test.ts backend/tests/object-query-decimal.test.ts backend/tests/semantic-service-scan.test.ts backend/tests/data-service-pagination.test.ts

# 3) 身份并发（真库；skip 不算通过）
npx tsx --test backend/tests/identity.test.ts

# 4) 台账自检（关闭规则、回归命令引用有效性）
node scripts/quality-gate.mjs
```

## 关闭流程（摘要）

1. 修复提交附「先红后绿」证据：失败用例 → 修复后通过。
2. 回归检查落到测试或门禁，并在本台账「防复发检查（命令）」列写明可直接执行的命令。
3. 生产/演示环境复跑通过（本地通过只算 `已修复待生产验证`）。
4. `node scripts/quality-gate.mjs` 的 `QA-01` 通过（命令可执行、引用文件存在）。
5. 复盘出一条「同类错误检查清单」，并入 [防复发机制](recurrence-prevention.md) 的复盘模板。
