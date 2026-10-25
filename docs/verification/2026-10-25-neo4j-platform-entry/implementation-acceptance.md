# Task 3 — 隔离真实账号与官方工作台验收

2026-10-25。实施范围：`tools/ontology-platform-acceptance/**`、忽略目录中的配置／证据和首次生成的 worktree `backend/.local` 配置。没有修改 backend/frontend 产品源码，没有操作正式工作区配置、3103/3104 服务、既有账号或共享服务生命周期。

## 结论与证据

实际 GoTrue → 平台持久会话 → 已发布 Shared 权限 → HTTP → Neo4j → 官方 dsh UI 的链路已验证。此报告不代表生产迁移、通用图查询或全部 G0/G1 生产门槛完成。完整后端回归由 controller 统一执行，315/315 通过、0 跳过、213450ms、exit 0；日志在 `.local/ontology-platform-acceptance/backend-full-tests.log`。

| 验证 | 结果 | 忽略目录 `.local/ontology-platform-acceptance/` 下的证据 |
|---|---|---|
| 环境保护 TDD | 第一批 4 个预期失败 → 5/5 通过；review 增补 3 个预期失败 → 8/8 通过 | `environment.test.mjs`，本次执行日志；`prepare.json`、`prepare-review-amendment.json` |
| 新库 schema-only | 新库 `metaontoos_personal_ai_146ddc8ebf`；41 张表逐表 0 行；app role 非 superuser、非 bypassRls | `provision.json`，`schema.private.sql` |
| 管理员／字段受限读者／无权限账号 | 使用本批实际创建的 GoTrue 账号，管理员 provider user 与平台 account 独立核对 | `live-2026-10-25T10-35-46-480Z/receipt.json` |
| HTTP 模型／发布／对象／关系／历史 | 9 个综合链路检查通过；字段投影、未发布权限、发布与写权限分离、own scope 拒绝、历史按当前权限、注销失效 | 同上 |
| 真实存储独立核对与自有后端重启 | 两个对象修订、关系参与者固定修订；同 id 重放不增实体修订；重启后原实际账号会话和对象不变 | 同上 |
| Graph 执行期间撤权／注销 | 真实 Neo4j 写锁使 HTTP 命令等待；PG 实际 idle-in-transaction 授权租约存在；角色变更／注销等待 Graph 完成，随后 403／401 | `lease-2026-10-25T10-28-06-128Z.json` |
| 真 HTTP unknown 回执 | 仅目标 operation 的 commit bookmark 已确认后丢一次回执；HTTP 返回 unknown；配置恢复后标记 committed，同 id 重放无重复，独立 Graph 恰为 1 revision／1 marker | `unknown-2026-10-25T10-31-56-052Z.json` |
| 第二工作区隔离 | 第四个新建 GoTrue 账号；原会话与原账号不能进入第二工作区；第二工作区对象／关系读回 null，目录为空；恢复后原会话读回原数据 | `cross-workspace-2026-10-25T10-33-05-372Z.json` |
| 官方 UI／手机布局 | 实际登录，数据中心 → 本体数据 → 对象详情 → 修订 1 → 关系 → 参与者固定修订；手机历史价格可见，无 document 水平溢出 | `live-2026-10-25T10-35-46-480Z/desktop.png`、`phone.png` |
| 正式平台数据保护 | 两次复核均为 41 表 count+digest 全等，changed=[] | `canonical-before.json`、`canonical-2026-10-25T10-30-02-262Z.json`、`canonical-2026-10-25T10-36-40-672Z.json` |

## 精确源码与浏览器产物

- 最后完整 live 检查 source HEAD：`af795612349a6de611ae3e7c782c09c071ea72c8`。
- 包含未跟踪新模块的 336 个后端／前端／宿主／验收源码文件 manifest：`37aea7ef9cd3768286beb97524bea94369710f802189bbdc8b321e681831cdc3`。
- 官方工作台 client SHA-256：`cc6cbc0e258160baf7e81079ed9da37bebf83ddfe45f93a053488fbf1188fb31`；实际浏览器 `/plugins/` 响应包含该完整构建产物，`servedClientMatches=true`。
- 原型快照 digest：`a8b305a5b3bff081a0d791bbbc49b196b983b5586d5f57a4ff24ec78a0862f25`。
- PG／Neo4j 容器身份和镜像摘要留在 `prepare.json`；每次实验均通过既有 G0 runtime gate，不创建或重启共享容器。

## 实际发现、修复与保留记录

1. 真实 HTTP 首轮发现 `x-metaontoos-principal/workspace/role` 未被身份头守卫拒绝。交回 Task1，负责人扩展守卫并加 RED/GREEN；自有 API 重启后真实复测通过。首次失败收据 `live-2026-10-25T10-22-28-312Z/receipt.json` 保留。
2. 验收脚本最初误以为登录后默认出现 `platform-home`，实际官方工作台默认会话页。保存 DOM／截图后改用现有 DATA 侧栏入口，没有修改产品行为；旧失败 `live-2026-10-25T10-23-47-511Z/receipt.json` 保留。
3. 重复独立 context 登录使旧 native 会话保留上个 cookie 的绑定，首次产生 `/metaontoos-platform/recognition-session` 409 `BINDING_CONFLICT`。使用标准“新会话”动作后提示自然消除。没有隐藏 toast、删除会话或放宽绑定保护。最终日志仍保留 1 条该 409 console error，pageErrors=0，不能声称全程零 console error。诊断 `browser-diagnose-2026-10-25T10-35-09-034Z.json` 保存触发路径和脱敏响应。
4. 中间截图仅拍到目录加载状态，随后加强为等待对象、价格及历史值真实可见才截图；中间证据未覆盖或删除。

## 可交互预览与资源保留

- 预览入口：`http://127.0.0.1:56653`；自有 API：`127.0.0.1:56654`。所有权 PID、启动参数、日志和重启历史在 `processes.private.json`。
- 账号和密码仅存在忽略文件 `accounts.private.json`，跨工作区账号在 `cross-account-*.private.json`。不在报告中复制密码、token、连接串或 provider keys。
- 使用独立浏览器 context；不要导入或覆盖主 3103 工作台 cookie。localhost 不同端口共享 cookie，测试一直使用全新 Playwright context。
- 临时 unknown 故障代理只绑定 OS 分配的 loopback 端口，固定上游为已验证 G0 Neo4j。实验后仅关闭本次 listener/socket，原 UI private config 字节和 SHA 已恢复并重启自有 API。
- 数据库、Neo4j 测试内容、4 个生成账号、全部失败／成功证据和预览进程均保留。无清库、drop、角色密码调整、容器重启或广泛清理。

## 运行方式

详见 `tools/ontology-platform-acceptance/README.md`。`environment.mjs prepare` 不创建库；首次 provision 先经过 controller 对具体 helper 的内部安全审查。`live.mjs`、`lease.mjs`、`unknown.mjs`、`cross-workspace.mjs` 使用 backend tsx 执行；配置切换实验必须串行。

## 独立提交与后续复核

controller 串行授权后已提交 `f5d765e`（`test(ontology): add isolated real-account platform acceptance`），仅包含 `tools/ontology-platform-acceptance/` 下 9 个源码／说明文件，共 446 行。提交前 guard 8/8 通过，暂存 diff check 无错误；逐文件与实际 private plan 中的连接串、密钥、token、密码匹配检查为 0。私有配置／证据与本报告均未进入本次提交。

Task2 正在补两个 UI 问题；本报告以上 UI 证据对应修复前已验证快照。待负责人确认后，追加“当前对象属 model v2、历史 revision 1 属 model v1”的真实浏览器验证，并重新记录 client 构建／实际服务指纹。等待期间不修改或重启现有预览。

## Task 3 review 修复轮次 1

两个 Important finding 已按 RED→GREEN 修复。新增 `safety.test.mjs` 四项测试先 0/4，再与既有 guard 合计 12/12 通过；原始日志 `task3-fix1-red.log`、`task3-fix1-green.log` 留在忽略证据目录。未重跑完整后端套件：controller 分别实测 315 项普通回归、151 项数据库回归均 exit 0。

独立修复提交：`d79534c8beadadea2ba45851f0c126cc6d59bed4`。RED 命令 `node --test tools/ontology-platform-acceptance/safety.test.mjs`，结果 tests 4 / pass 0 / fail 4；GREEN 命令 `node --test tools/ontology-platform-acceptance/environment.test.mjs tools/ontology-platform-acceptance/safety.test.mjs`，结果 tests 12 / pass 12 / fail 0 / skipped 0 / exit 0（360.8134 ms）。暂存检查与实际 private 值匹配检查通过，无敏感配置进入提交。

- 完整 regression receipt 落盘后，任一 child 非零退出或 signal 都抛出安全失败并导致 CLI 非零。测试覆盖实际 exit 7 子进程、signal outcome、落盘完整性和独立 CLI 退出状态。
- `loadEnvironment` 在任何进程操作之前读取并核对实际 `ui-config.private.json`，完整比较 generated plan 的 DB URL、工作区、端口、web origin、auth origin、secrets、Neo4j origin／namespace 等字段。错误仅输出通用拒绝码，不输出实际值。
- 两项实验使用 WeakMap 登记的不可伪造进程内许可：fault 仅允许当前实际存活且绑定本机的自有 HTTP listener 精确端口；cross-workspace 只能使用 helper 自行生成的成对随机工作区／bootstrap 邮箱。DB、namespace、secrets、auth origin 和端口保护不被覆盖。负例覆盖生产 DB、主工作区、任意 Graph origin／namespace、auth／端口／secret 漂移及伪造许可。

## 最终真实 UI／宿主刷新与提交绑定

刷新工具单独提交 `72ebbd63c1c52612e6b26e741839290c836e0c4e`（`test(acceptance): verify current host receipts and cross-model history`），仅 `browser-diagnose.mjs`、`live.mjs`、`verify.mjs` 三个 owned 工具文件。root 文档及所有私有配置／证据未暂存。

### 保留失败与实际诊断

`live-2026-10-25T10-53-52-414Z/receipt.json` 是 9/10 的实际失败尝试，未覆盖。真实宿主回执和两个模型引用的 HTTP 验证执行后，脚本在 `getByLabel('已发布模型／版本', {exact:true})` 等待超时。

独立新 browser context 的实际 DOM 证据 `browser-diagnose-2026-10-25T10-56-48-949Z.json` 显示：精确 label 匹配 0，`select[name="semantic-model"]` 匹配 1；包裹 select 的 label 文本包含三个完整 option，因此精确名称假设不成立。控件及三个已发布版本正常显示。脚本据此改为实际 select name，明确选择模型版本；没有隐藏 UI、放宽产品 guard 或改变产品源码。今后失败会同时保留 failure screenshot 和 DOM 文本。

### 最终通过证据

`live-2026-10-25T10-57-25-645Z/receipt.json`：10/10 通过，consoleErrors=0，pageErrors=0。此前初始绑定 409 和 locator 失败记录均保留，不能将它们改写为本次零错误结果。

- 自有工作台通过精确 PID／预期完整参数核验后重启 `63208 → 67908`，不只重建 client 文件；新进程加载新宿主代码。宿主 `semantic-api-host.mjs` SHA-256：`f9cec105d24935f5fd6a8f418358819ee9ccb20d8c372dd4f768d70c4dc7c226`。
- 实际浏览器 `/plugins/` 包含完整构建产物，client SHA-256：`38cfcfba261b0609375492c7ff26180133ef6bda8326c2ce6bb4658bc7b60cf3`，servedClientMatches=true。
- 通过官方宿主真实创建／发布模型并写对象；committed、rejected `PROPERTY_TYPE`、conflict `REVISION_CONFLICT` 的完整 JSON 均与直接真实 backend API 回执 `deepEqual`，未被转换为 unknown 或其他结果。
- 当前 `g2_evolving` revision 2 的实际模型为 `acceptance_evolution` v2，digest `235ccede2c382f7ed61ce82639457e5527bf0341db6c7e7358d5473fa9e4d266`；值 price 228.5。UI 选择仍是 v2，读取 revision 1 后真实模型显示为 v1，digest `729d0ed096de5ea43208ed917d0a8a4b88a3cc13674cc307305466650af532e4`；值 price 128.5。HTTP 和实际 DOM 双重断言，手机无 document 水平溢出。
- 新图：`model-v2-current.png`、`model-v1-history-desktop.png`、`model-v1-history-phone.png`，均在上述最终 live 目录；手机历史模型 v1 和价格 128.5 真实可见、无遮挡。
- 最终定向命令 `node --test tools/ontology-platform-acceptance/environment.test.mjs tools/ontology-platform-acceptance/safety.test.mjs integrations/dsh-workbench/test/semantic-api-host.test.mjs` 为 21/21、0 fail、0 skip、exit 0、358.6161 ms；日志 `task3-final-focused.log`。包含宿主 9 项真实 HTTP 测试及其 17 种不可信 2xx 回执拒绝用例。

### 执行快照到提交的内容映射

最终 live 执行时 HEAD 为 `d79534c8beadadea2ba45851f0c126cc6d59bed4` 加上上述三个 owned 工具的待提交内容。提交后重新计算 338 文件 manifest，仍为 `7cd736b098d2980282c9c226117c646c8087aecd78f44a7a750bfdf5211deba2`：338 文件相对执行快照的原始字节变更数为 0。

逐一读取 `git show 72ebbd63c1c52612e6b26e741839290c836e0c4e:<path>` 对照这 338 个文件：25 个 raw bytes 相同，其余仅 Windows checkout CRLF／Git blob LF 差异；统一换行后的内容差异为 0。映射收据 `final-source-binding.json` 保留逐文件工作区 hash、commit blob hash 和匹配标记。这将实际执行的源码内容绑定到最终提交，不将旧 HEAD 收据伪称为新 HEAD 重新执行。

所有测试后最终 canonical 快照 `canonical-2026-10-25T10-59-41-091Z.json` 与 before 的 41 张正式平台表 count+digest 全等。预览、自有数据库／namespace、测试账号和全部证据继续保留。controller 的数据库完整回归日志已复核：151/151、0 fail、0 skip、114489.2975 ms；没有因本轮工具修复再跑完整 315／151 套件。
