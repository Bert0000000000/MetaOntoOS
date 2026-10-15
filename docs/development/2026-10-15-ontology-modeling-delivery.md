# 本体建模交付与本机验收

2026-10-15，本体全部六导航与九对象页签接入原生React业务页面。关联语义、关系、动作契约、步骤拓扑、来源绑定、业务/识别/取值规则、来源副本预览、版本核对/发布/恢复经官方dsh同源代理 → NestJS → Drizzle → 现有Supabase PostgreSQL持久化。共享配置与固定开发环境的配置/授权/启动能力一并保留。

语义独立发布，消费者固定semanticId/version，新版本不自动升级。发布检查绑定保存修订与目标，服务端复核依赖、范围及核对凭据；历史不可变，恢复仅创建新模型草稿。浏览器迁入的历史单独标为迁入记录，不能作为正式预览或恢复来源。核对/预览POST在实际解析的处理器与仓储事务中按read授权，命令按write授权，保留共享授权锁与权限撤销后的拒绝行为。

## 本机证据

实现阶段使用隔离工作树及临时3113/3114宿主/API，新的UUID测试工作区、测试专用token/vaultKey/home。该阶段正常3103/3104、原目录、外部私有配置和会话目录均未重启或修改。本机没有以`CI=true`绕过写入保护。本文记录实现阶段验收；最终提交、CI和运行入口以交付说明与GitHub Actions对应SHA为准。原目录存在并行工作时，3103/3104可继续保留原实例；最终展示可使用独立3113/3114，读取原有正常工作区配置，不复制密钥或开发home。

- 完整浏览器18项通过：对象/属性及七类定义创建、详情、修改、删除；语义独立1.0/2.0发布与固定引用升级/解除；单位/枚举/时间/指标特殊字段真实表单保存与重开读回；动作/绑定依赖拒绝；传输失败及409输入保留、关闭继续和三方字段重放；旧发布凭据拒绝与显式审阅；版本比较/恢复。
- 来源预览读取数据库中已登记的来源副本，在正式模型与改名草稿之间使用各自属性列，并核对实际来源记录值、示例标记及缺失更新时间。未生成浏览器预览结果，也没有运行任意表达式或企业动作。
- 完成后模型修订58。API snapshot、SQL workspace、objects镜像及最新history一致。仅重启本次API后，全新浏览器再次读回全部七类定义、语义历史、正式模型和来源预览；拥有独立重启证明，未借用较早对象持久化套件的证明。
- 六导航/九页签、全局规则范围、模态背景隔离与焦点循环、明暗主题、390px无页面横向溢出、单一官方composer通过。页面错误0、模型消息请求0。
- 同一临时工作区另运行2项只读模式检查：无本体写请求，前后SQL状态一致。这是实现阶段的隔离测试工作区证据；正常工作区的最终只读验收及使用入口由控制器根据最终提交与并行工作状态另行记录。
- 最终客户端SHA256为`c31d671a3a2926525480982daa73a8d5b15af9858ae506dfe2d1b8dc0435374e`，实际`/plugins/`响应包含同一客户端字节，重启后再次匹配。

临时服务已全部关闭，3113/3114释放，八表只删除精确UUID工作区。清理前后全表数量及逐行摘要一致：本体workspaces2、objects7、drafts10、model_history13、draft_history52；共享workspaces2、history2、secrets0；Auth用户0、Storage对象0。正常本体与共享数据未改写。固定3103/3104及Supabase监听进程保持原PID。

原始报告、SQL摘要、重启/清理证明和私有回执保留在忽略目录`integrations/dsh-workbench/.local/modeling-acceptance/evidence/`，不要分享其私有配置、来源原始副本或认证入口。下图只包含隔离测试定义及原生工作台，无秘密或企业记录。

![已加载的原生关系定义与官方输入区](assets/ontology-modeling-20261015.png)

## 验证与复现

合并树完整检查：frontend125项、integration45项、backend31项、真实PostgreSQL19项通过，前端构建与前后端/宿主类型检查通过。之后新增的保护断言定向检查：integration46项、开发启动器3项、建模API/数据库5项通过，后端类型检查通过。没有因报告文案修改重复无关套件。

从仓库根运行：

```powershell
node integrations/dsh-workbench/scripts/run-ontology-modeling-local.mjs
```

该脚本要求已安装运行时、已有受限本机数据库配置/迁移管理员测试配置，以及已有数据库来源副本。只读取数据库目标/操作员，生成新的测试凭据；核实3113/3114空闲，使用`.local/modeling-acceptance`命名bundle/home，启动本次进程，执行写入、独立重启和只读检查，最后停进程并精确清理。它不会迁移数据库、调用根开发启停命令或覆盖正常vaultKey。

固定实例最终只读调用示例（由维护该实例的控制器执行）：

```powershell
$env:METAONTOOS_RUNTIME_FILE='D:/Hermes/Workspace/10_Projects/MetaPlatform-Ontology/integrations/dsh-workbench/.local/development/runtime.json'
$env:METAONTOOS_API_CONFIG='D:/Hermes/Runtime/MetaOntoOS/development/backend-config.json'
$env:METAONTOOS_MODELING_OUTPUT='C:/Users/houuu/.codex/worktrees/ontology-object-modeling/MetaPlatform-Ontology/.superpowers/sdd/2026-10-15-ontology-modeling-completion/canonical-readonly'
node integrations/dsh-workbench/scripts/test-ontology-modeling-browser.mjs --read-only
```

运行回执目录默认提供相邻`plugin/client.js`；不同bundle可显式设置`METAONTOOS_MODELING_CLIENT_FILE`。只读模式通过请求守卫仅允许GET及check/preview两个读POST，不点击对象“+创建”（该按钮立即写创建草稿），不保存、删除、停用、发布或恢复正常定义。临时写入还要求显式变更开关、UUID测试前缀及3113/3114双端口匹配。

CI完整建模套件位于旧对象持久化初始化之后、最终共享套件之前，保留原对象重启读回、建模专属重启读回、共享重启读回与共享只读阶段。本文保留实现阶段的检查记录；最终提交的整分支复审、正常工作区只读验收、运行入口及托管CI结论，以交付说明和GitHub Actions对应SHA为准。本机成功不能替代托管CI结果。

本轮边界：来源为已有持久化副本，示例仍为示例，更新时间缺失仍明确显示；没有宣称外部企业连接、企业SSO、多租户登录、业务记录写入、动作/规则/编排执行或模型调用。此前UI交付记录及历史原型证据保持其原日期与范围。
