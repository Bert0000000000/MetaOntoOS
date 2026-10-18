# MetaOntoOS × official dsh workbench

本包把 MetaOntoOS 业务页面和原型接入**真正的官方 DeepSeek Harness Web UI**。模块作为主页面，非对话页面在主内容区域提供悬浮的官方输入区，可展开为最右侧聊天栏。会话、聊天记录、模型选择、附件、命令和发送流程均复用 dsh。2026-10-15 起本体全部建模导航/页签与共享配置直接挂载React并接入实际Supabase；其他中心显示尚未开放，原型仅保留为独立参考。

## 统一平台入口

日常开发使用主目录 main 的固定 **3103** 入口与 **3104** API，在仓库根目录执行 `npm run dev` 或 `npm run dev:restart`，详见[固定开发环境](../../docs/development/local-environment.md)。登录与平台首页采用 React + TypeScript，认证配置与隔离验收见 [FRONTEND.md](FRONTEND.md)；该文档的 3101 是通用隔离启动默认值。

原 ontology-object-modeling 工作树上的 3103/3104 实例已收敛到上述固定环境，既有本体数据和会话保留。本体使用 `/metaontoos-platform/ontology-api` 同源代理；官方准入、Origin及账号/人员授权通过后，由宿主加入私有服务凭据，浏览器不读取数据库秘密。

目录和首页使用同一数据库模型。模型与创建草稿分别保存；自动保存需服务端读回一致，失败或冲突保留当前输入。草稿支持继续/移除/恢复，完成创建原子写入对象与修订且可幂等重试。实际链路及重启读回验收运行 `npm run test:ontology`，证据见 [ontology-persistence](verification/ontology-persistence/README.md)。

3103现使用真实邮箱密码账号，根目录`npm run auth:setup`初始化`admin@MetaOntoOS.com`，密码由本人设置。原生dsh仍运行于同一个可信操作员home，因此只有完整shared.manage管理员可以进入；统一WebServer适配器保护原生HTTP/RPC/SSE/WebSocket，并在退出或权限变化时关闭连接。普通业务请求按实际人员实时检查共享授权。详见[账号接入及边界](../../docs/development/2026-10-15-account-auth.md)，后文官方准入流程仅供无账号配置的隔离实例参考，不能绕过3103账号门禁。

## 启动

本轮已经运行的 `3099` 布局工作台使用独立入口。在本目录复现：

```powershell
node scripts/build-layout.mjs
node scripts/start-layout.mjs
```

该入口要求已有 `.local/home/` 和已验证的原型 active 版本，沿用当前会话与配置，不新建 home、不重新采集并行修改中的模块。它把布局客户端构建到 `.local/layout-builds/<内容摘要>/` 并逐文件验证；不覆盖共享 `lib/client.js`。端口占用时直接失败，不停止其他服务。运行回执的 `clientRoot`、`clientDigest`、`clientManifest` 记录实际产物，且不在控制台输出认证入口。

首页和登录框架使用上述独立平台入口。以下为包的通用安装流程，模块布局的验收产物仍由其专用入口固定。

需要 Node.js 24 或以上及 npm。在本目录运行：

```powershell
npm run setup
npm test
npm start
```

运行时固定为 `@deepseek-ai/dsh@0.2.1-alpha.5`；包根 `package-lock.json` 锁定传递依赖。`setup` 复制清单到 `.local/` 并执行 `npm ci --prefix .local`，安装位于 `.local/node_modules/`。全局 dsh 及其既有 home 不受影响。安装脚本是否执行遵循本机 npm 的策略；本包不要求放宽该策略。alpha.5 的官方 settings 客户端为已认证的非 loopback Web 连接使用 Host 配置镜像，无需修改官方 bundle 或伪造 `isLoopback`。

默认仅监听 `http://127.0.0.1:3099/`，启动不自动打开浏览器。可通过 `METAONTOOS_DSH_PORT` 更换端口；端口占用会由官方启动报错，不会关闭其他服务。`Ctrl+C` 只终止本次启动的子进程。

新 home 为本包 `.local/home/`。首次启动可能显示官方开发预览声明和可稍后配置的模型设置提示。本次界面验收可跳过模型配置；需要使用原生模型功能时按官方设置配置。插件不会发送消息或开始模型轮次。

## 建立本地浏览器访问

官方本地访问凭据与企业用户登录是不同边界。启动后，宿主插件将官方认证入口写入忽略文件 `.local/runtime.json` 的 `entryUrl`，同时保存不含凭据的 `origin`、进程号、版本和 home 路径。不要提交、分享或打印该文件的 `entryUrl`。

在本目录执行以下命令可在默认浏览器打开认证入口，且不在终端打印它：

```powershell
Start-Process -FilePath ((Get-Content -Raw .local/runtime.json | ConvertFrom-Json).entryUrl)
```

官方入口通过 `303` 重定向设置浏览器访问 cookie，随后地址移除凭据。同一浏览器之后直接打开 `http://127.0.0.1:3099/`。业务 iframe 固定使用 `/metaontoos/index.html?embed=dsh&center=ONTO&page=objects` 等同源地址，不携带 token。新的浏览器上下文需重新从官方入口建立 cookie。该 cookie 不是企业 SSO。

## 固定原型版本

`build` 和 `start` 从 `docs/prototypes/` 采集内容快照到 `.local/prototypes/<SHA256内容digest>/`，复制 HTML、assets、tests 及历史 verification。它先读取源文件清单和 SHA256，复制时逐文件核对，完成后再核对整个源清单和副本；源文件短窗口内变化最多重试三次，仍不一致则明确失败，保留原 active 版本。源目录中的 symlink/junction 被拒绝，依赖目录、`.git`、`.local`、环境凭据、私钥及浏览器认证状态文件按名称排除。不会递归删除或覆盖已有内容快照。

每个版本旁的 `<digest>.manifest.json` 保存源根路径、采集时间、相对路径、文件长度、逐文件 SHA256 和整体内容 digest；`.local/prototypes/active.json` 仅为原子更新的本地指针。宿主验证指针、目录边界和完整清单后，固定托管本次快照；运行中修改原型源目录或创建新的 active 指针不会改变正在服务的版本。响应只允许清单内文件，文件内容被意外改动会返回 `409`，不会把改变后的内容当作已验证版本返回。

`.local/runtime.json` 的 `prototypeRoot`、`prototypeDigest`、`prototypeManifest`、`prototypeSourceRoot` 记录实际托管版本。复跑原型测试时，从 `prototypeRoot/tests` 选择脚本，并通过 `WORKBENCH_OUTPUT_DIR`、`CONTEXT_OUTPUT_DIR`、`DSH_EMBED_OUTPUT_DIR` 将输出指向源目录本轮 verification 的**绝对路径**，避免修改快照。本体与嵌入浏览器测试也可用源目录 runner，设置 `PROTOTYPE_ROOT` 为快照的绝对路径；报告另记实际 runner 的 SHA256 与页面根目录。需要更新界面时重新启动本集成即可捕获新版本；旧快照仍保留。

## 使用

左侧顶部在原生“插件”入口上方提供本体、数据、AI、应用及共享配置五入口，按上述顺序排列。点击后相应模块直接占主工作区，中心内部页面复用原型本身的工作主题和 ModuleCatalog。模块浏览不要求先创建聊天会话。

五个中心的面包屑统一放在主工作区最上方导航条，随模块内部页面切换同步更新。内容区不重复显示路径；客户端只读取自有同源模块的路径文字并调整运行时显示样式，不修改固定原型快照或业务状态。窄屏保留完整路径文字，超长末级路径省略显示并提供标题提示。

在首页、模块、插件和自动化任务等非对话页面，默认在主内容区域底部悬浮显示当前官方输入区。输入窗口最大宽度为 800px，对齐实际工作内容列，排除模块侧栏；高度跟随原生输入内容，长草稿在编辑区内滚动。模块 iframe 保持完整画布高度，滚动内容末端增加与输入高度匹配的留白，末尾操作可滚到输入窗口上方；弹出键盘时也补偿不可见的底部高度。侧栏拖拽、收起或窗口变化时跟随内容范围，左侧导航保持完整高度。“展开对话”恢复右侧聊天栏，“收起对话”回到悬浮输入。切换模式、中心或原生主页面时不创建额外会话、不发送模型消息。没有会话或工作目录时明确提供前往官方对话配置的入口，保留官方输入前置条件。

悬浮模式直接显示原生输入窗口，不再提供“快捷输入”标题、会话标题栏或额外卡片边框；展开按钮通过官方输入工具栏扩展槽放在模型选择旁。打开模块模态表单或编辑抽屉时，悬浮输入暂时隐藏并退出焦点路径，关闭后恢复原草稿。对话栏只有一个 `conversation.content` 工厂实例，展开与收起只改变该容器的位置和记录区显隐，保留同一编辑根、草稿、模型和附件状态；待处理审批会自动展开。回到原生对话主页面时同步卸载插件输入区并恢复官方右栏，避免同一会话出现两个可编辑输入根。

主模块 iframe 的稳定 `name` 为 `metaontoos:<sessionId或workspace>:main-<center>`（各段采用 URL 编码），不携带凭据；原型据此恢复并隔离未提交表单缓冲。业务草稿与聊天输入分别由原型和官方会话负责。此前右侧模块类型仍登记以兼容已有会话标签和关闭守卫；新的菜单入口统一打开主页面。

## 扩展与访问边界

- `src/client.mjs` 使用公开 `sidebar.panellist`（负数排序置于“插件”前）与 `main`，旧右侧类型保留兼容。
- `src/conversation-dock.mjs` 使用公开的 additive `shell.overlay`、临时 `rightbar` shadow、当前 Session 标准属性及 `conversation.content` 工厂。通过公开 `data-rightbar-col` 标记测量当前固定 SDK Frame 中相邻的主列以及插件自己的右栏占位，不依赖生成的私有 CSS 类，不修改官方核心或搬运官方 DOM；主对话恢复后撤销临时覆盖。展开层左边缘保留原生右栏拖拽把手的点击通道。
- `src/composer-canvas.mjs` 只增强自有同源 `/metaontoos/` iframe 的运行时显示样式，在 `#main-content` 末端补足滚动空间；快照文件与业务数据不改动。宿主和文档观察器跟随 iframe、内容列及原生滚动节点替换；卸载时移除自有样式并恢复原属性。原生页面只增加自有滚动标记与装饰性留白，不移动原生节点。
- `src/host.mjs` 通过官方 `webServer.register({kind:'prefix'})` 托管 `/metaontoos/`，每次请求显式调用官方 `connection.requestRejection`，沿用 Host/Origin 与浏览器 cookie 鉴权。
- 静态根仅为包内 `.local/prototypes/` 下通过完整哈希校验的 active 内容目录，不接受请求指定根目录。路径先解码、拒绝 `..`、反斜杠、空字节和坏编码，再通过 `realpath` 阻止符号链接越界。只允许清单内的明确静态文件类型、GET/HEAD，目录不枚举。
- `.local/`（home、cookie 认证入口、日志、依赖和本地浏览器状态）全部忽略。`lib/client.js` 是可重建产物，源码和锁文件纳入交付。

## 验证与升级

```powershell
npm test
npm run smoke
```

测试先验证缺失行为失败，再实现并覆盖中心地址、无会话的显式创建、未认证访问、HTTP 方法、恶意路径及文件根边界；另覆盖快照追溯、链接拒绝、运行时源修改隔离、篡改拒绝及采集中持续变动不发布。`smoke` 连接正在运行的官方宿主，验证匿名原型 `401`、官方 cookie exchange `303`、恶意 Origin `403`、真实 boot graph 包含插件、带 cookie 原型 `200` 及响应内容与快照 manifest 一致；输出不含凭据。完整浏览器验收及截图由仓库 `docs/prototypes/verification/dsh-workbench/` 的本轮记录提供。

3101 平台的悬浮输入浏览器验收在本包运行 `npm run test:floating-input`，结果见 `verification/floating-input/current/`；检查完整画布、内容列对齐、末尾操作可达、多行输入、编辑抽屉退让、侧栏拖拽、五中心与原生页面、单实例编辑、草稿及窄屏布局，并核对实际送达客户端的字节。键盘与异步节点替换使用明确的几何／生命周期 fixture；实体手机键盘尚未验收。`verification/floating-input/baseline/` 保留旧布局不满足主区悬浮约束的失败证据。

3099 已运行的布局工作台仍使用其固定客户端版本，未覆盖该产物或重启服务；其历史验收运行 `node docs/prototypes/tests/dsh-page-layout-browser.cjs`（仓库根目录），结果见 `docs/prototypes/verification/dsh-page-layout/`。旧 `dsh-official-browser.cjs` 验证的是此前右侧模块布局，作为历史验收保留。

升级需同时修改精确运行时版本、锁文件和启动版本校验，在新的独立 home 验证五入口主页面、最右侧对话、收起后输入与主区宽度、单实例编辑、会话与业务草稿、原生对话恢复及未认证/越界访问后再采用。不要用全局安装替换或复用用户原有 home 验证升级。

当前运行时以官方 npm `0.2.1-alpha.5` 包与锁文件为准；启动守卫比较已安装版本与精确 pin，运行回执读取官方安装清单。早期布局契约的源码参考仍为 [`d743267388641bc76f17c45ce8b4c231aed1d32c`](https://github.com/deepseek-ai/deepseek-harness/tree/d743267388641bc76f17c45ce8b4c231aed1d32c)，历史验证报告保留其原版本。

插件现有客户端源码所用的 `dsh-client-ui-primitives` 与 `dsh-client-ui-slots` SDK 同样精确固定为 alpha.5 开发依赖；新版运行图不再传递安装它们。`primitives` 仍作为浏览器端 external 由官方前端提供，`slots` 只用于类型声明，不增加个人镜像的 Host 插件或权限。

`node --test test/authenticated-settings-client.test.mjs` 运行发布包的真实 settings 浏览器工厂，通过官方 Cordis、ConfigEditor、Settings 与 SettingsController 在私有临时 profile 中验证非 loopback 加载、写入、冷启动读回、secret 脱敏、旧 revision 拒绝与只读 Host。`@deepseek-ai/dsh-client-store`、`react`、`zustand`、`immer` 的精确开发依赖仅用于执行真实浏览器 store；生产镜像仍以 `npm ci --omit=dev` 安装。RED 可设置 `DSH_SETTINGS_TEST_DEPENDENCY_ROOT` 指向只读旧 `.local` 图；测试开发依赖必须安装在自己的工作树，禁止对依赖 junction 执行 npm。

个人运行时镜像由受控发布步骤提前准备，在本包运行 `node scripts/build-personal-runtime.mjs`，默认标签自动使用精确 pin：`metaontoos-personal-dsh:0.2.1-alpha.5`。构建仅使用白名单与摘要校验的上下文，保留非 root 用户、只读根文件系统与账号持久卷约束。发布前核对镜像内官方版本、非 root 导入、源 manifest 与 image ID，并将同一不可变镜像关联到该标准版本标签；现有更新器只应用已经准备好的本地镜像。账号切换前按发布流程备份数据库和相关账号卷并保留回滚版本；镜像构建不是公网验收通过，完整流程见[修复契约](../../docs/development/2026-10-18-dsh-alpha5-repair-contract.md)。

对准备好的生产镜像运行 `PERSONAL_RUNTIME_IMAGE=<候选镜像> node scripts/smoke-personal-runtime.mjs`（PowerShell 用 `$env:PERSONAL_RUNTIME_IMAGE` 设置）。smoke 在自己创建的两个临时账号容器中检查认证后的原生 HTML、官方 boot graph，以及页面直接列出的本地 script/modulepreload/preload 资源的状态和 JavaScript MIME；Cookie 不发送到外部地址。它仍不执行浏览器脚本，完整前端注入解析、提供商目录和保存读回还需候选镜像的真实浏览器验收。

## 本体建模验收

本体建模命令、独立语义发布、模型核对/发布/恢复及来源副本预览经受保护同源代理进入NestJS/Drizzle。核对与预览POST由已解析处理器及仓储事务按read授权，命令按write授权。保留共享授权锁、固定引用及历史不可变边界。

从仓库根运行 `node integrations/dsh-workbench/scripts/run-ontology-modeling-local.mjs` 可使用已安装运行时创建临时3113/3114 UUID测试工作区，执行真实Supabase UI→API→SQL及独立API重启/全新浏览器读回，最后关闭本次进程并清理八表精确测试范围。它不调用根开发启停命令，不沿用正常vaultKey/home，不绕过本机变更保护。私有证据在 `.local/modeling-acceptance/evidence/`，不要分享runtime认证入口或原始私有报告。

正常固定实例使用 `test-ontology-modeling-browser.mjs --read-only`，并指定 `METAONTOOS_RUNTIME_FILE`、`METAONTOOS_API_CONFIG`、`METAONTOOS_MODELING_OUTPUT`（必要时 `METAONTOOS_MODELING_CLIENT_FILE`）。此模式禁止所有本体写请求，绝不点击对象“+创建”；只打开/取消尚未提交的编辑器，覆盖六导航/九页签/全局规则与主题窄屏。CI完整建模在原持久化初始化后运行，拥有独立的随后API重启证明，最后保留共享套件及共享只读阶段。详见[建模交付记录](../../docs/development/2026-10-15-ontology-modeling-delivery.md)。
