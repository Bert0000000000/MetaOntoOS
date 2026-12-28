# MetaOntoOS

> 以本体描述业务，以数据承载事实，以 dsh 为智能体工具层，以应用组织分析与经授权执行。

[![CI](https://github.com/Bert0000000000/MetaOntoOS/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/Bert0000000000/MetaOntoOS/actions/workflows/ci.yml)

MetaOntoOS 是面向企业的本体驱动平台。项目先建设平台能力，而不以某个具体业务场景作为设计起点：用本体统一业务语义与对象识别，通过数据集成连接企业系统，在应用中组织流程、任务和经确认的业务写操作，由 AI 中心组织数字员工、知识与任务。DeepSeek Harness（dsh）作为独立的智能体工具层接入，不承担平台业务权威。

当前版本处于 **开发版（pre-1.0）**。已有可运行的 HuntianOS 官网与登录、官方 dsh 统一工作台、本体中心、数据中心、AI 中心数字员工、共享配置，以及支持多绑定自建应用和版本化运行的应用中心首批服务。本文中的“可用”均指开发环境中的实际实现；生产环境已完成腾讯云单实例受控发布，但默认关闭自动发布，当前主线的后续改动仍待生产验证。

![平台首页：本体图谱工作台](docs/assets/readme/platform-home.png)

_平台首页：以“本体图谱”呈现当前工作区的已发布模型（对象类型、关系与属性），可拖拽平移、缩放并进入本体中心；左侧为工作台功能导航，顶部切换首页与五个中心，底部输入框用于发起对话或调用指令。截图为开发环境示例数据。_

## 目录

- [项目定位](#项目定位)
- [设计原则](#设计原则)
- [当前实现状态](#当前实现状态)
- [界面样例](#界面样例)
- [技术栈](#技术栈)
- [系统架构](#系统架构)
- [仓库结构](#仓库结构)
- [快速开始](#快速开始)
- [配置与安全](#配置与安全)
- [开发与验证](#开发与验证)
- [持续集成](#持续集成)
- [文档](#文档)
- [贡献约定](#贡献约定)
- [许可证](#许可证)

## 项目定位

MetaOntoOS 采用“四个业务中心 + 一个共享配置中心”的组织方式：

| 中心 | 主要职责 |
| --- | --- |
| 本体中心 | 业务语义、对象、属性、关系、规则、统一对象识别、来源绑定、取值规则、语义发布与对象查询 |
| 数据中心 | 数据源、连接器、同步副本、按需查询、平台内业务记录及实际数据操作 |
| 应用中心 | 自建应用、流程与表单、对象工作台、分析决策、业务任务、人工确认及经授权的业务动作 |
| AI 中心 | 数字员工、知识库、任务与测评，以及规划中的 MCP/A2A 等智能资源与协作能力 |
| 共享配置中心 | 人员与身份登记、角色与授权、执行策略、加密凭据、公共参数、品牌与外观及 dsh 功能开关 |

平台与 dsh 的关系是：MetaOntoOS 负责业务定义、事实、授权与结果；dsh 负责智能体运行、工作台交互和工具调用。两者通过受控的插件、网关与业务接口衔接。

## 设计原则

- **本体描述业务，数据承载事实。** 本体负责统一对象识别、来源绑定、取值规则和业务对象查询；数据负责实际记录的获取、同步与读写。
- **业务写操作统一由应用中心组织。** 普通记录维护、流程触发和 AI 委托等写动作，统一经过授权检查、必要的人工确认和结果跟踪；模型发布、知识维护、数据源配置等专业管理操作仍归各自中心。
- **先草稿、核对、再发布。** 业务定义、流程和规则保留草稿与发布版本，并明确生效范围；已开始的任务保持启动时的流程版本，需要更新时进行显式迁移并核对影响。
- **多来源记录统一呈现。** 同一真实业务对象在不同系统中的记录统一识别和查看，保留每项信息的来源与写入位置；属性冲突由企业配置权威来源和业务规则处理，并保留例外核对。
- **认证与业务授权分离。** Supabase Auth 负责身份与会话；企业业务权限由共享配置、当前人员和实时授权共同判断，不能把登录身份直接当作业务权限。
- **正式产品路径不使用 Mock 回退。** Mock、示例数据和故障 fixture 只用于隔离测试或独立原型；正式页面在服务不可用或授权失败时明确失败，不自动写入示例。

## 当前实现状态

状态说明：

- **开发可用**：已在固定开发环境实际运行，并有源码、数据库或浏览器验收记录。
- **首版可用**：核心链路已接入真实前端、API 和持久化，但仍缺少部分消费者或生产治理能力。
- **部分落地**：已有受控发布或实测记录，但能力和治理范围仍不完整。
- **交互原型**：仅用于设计评审与隔离验证，未接入正式业务服务。
- **规划中**：尚未形成可交付实现。

| 范围 | 状态 | 当前内容 |
| --- | --- | --- |
| 官网与登录 | 开发可用 | HuntianOS 品牌官网、登录页、动效偏好与本地意向登记；登录接入 Supabase Auth 邮箱密码账号 |
| dsh 统一工作台 | 开发可用 | 官方 dsh `0.3.0-rc.4` 独立插件；纸感浅色主题、顶部首页与五中心导航、侧栏功能菜单、底部浮动输入框；有效账号使用独立运行时，平台管理操作受实时授权控制 |
| 本体中心 | 首版可用 | 领域本体总览（领域即本体容器）、对象目录、四步创建、对象/属性/关系/语义建模、草稿与修订、核对/发布/恢复、来源绑定、本地文件识别与数据预览 |
| 共享配置中心 | 首版可用 | 人员与身份登记、角色与授权、执行策略、AES-256-GCM 加密凭据、公共参数、品牌与外观、dsh 功能开关与变更记录 |
| AI 中心 | 首版可用 | 内置 HuntianOS 企业本体分析与决策助手；数字员工草稿、发布与停用；知识库组织与检索；任务与测评入口。模型沿用发起人的 dsh 原生配置；自建员工完整执行、AgentTeam 消费、MCP/A2A 连接与完整工具策略尚未接通 |
| 数据中心 | 首版可用 | 独立文件建集、HTTP JSON 来源与检查、同步副本与按需查询、业务对象与属性来源映射读取、运行检查点和版本分页、数据服务契约与调用证据、来源消费者、资产配置与数据权限；数据库连接器、技术质量执行、数据运算及调度仍待实施 |
| 应用中心 | 首版可用 | 自建应用（每个应用支持 1–6 个对象绑定）、应用工坊发布与实时预览、不可变发布版本与直接链接、运行会话固定版本快照、提案—人工确认—执行—补偿与运行记录、退役恢复在途运行；尚无版本历史界面，浏览器端到端由隔离路由 fixture 驱动，最新改动待生产验证 |
| 生产部署与企业治理 | 部分落地 | 2026-12-17 完成腾讯云单实例受控发布与只读核验，自动发布默认关闭，当前主线尚未上线；企业 SSO/MFA、多租户生产治理、高可用、备份恢复和容量治理仍待实施 |

更细的交付边界和验收记录见 [开发记录](docs/development/) 与 [原型验证](docs/prototypes/verification/)。

## 界面样例

以下截图于 2026-12-28 取自开发环境的实际运行页面或隔离验收，使用本地示例数据，不代表生产部署或真实企业数据；各图采集来源、尺寸与边界见[截图素材说明](docs/assets/readme/README.md)。当前界面品牌名为 HuntianOS。

| 官网首页 | 登录平台 |
| --- | --- |
| <img src="docs/assets/readme/website-home.png" alt="官网首页" width="420"> | <img src="docs/assets/readme/website-login.png" alt="登录平台" width="420"> |
| HuntianOS 公开官网：平台定位、客户问题、平台架构与联系入口，并提供登录与进入工作台入口 | 账号密码登录接入 Supabase Auth；业务权限另由共享配置与当前人员实时判定 |

| 本体中心 | 数据中心 |
| --- | --- |
| <img src="docs/assets/readme/ontology-center.png" alt="本体中心" width="420"> | <img src="docs/assets/readme/data-center.png" alt="数据中心" width="420"> |
| 领域本体总览：业务领域即本体容器，管理本体概念、对象类型与关系 | 数据中心 / 业务对象：按对象类型查看业务对象与关系，核对属性来源映射并遵守数据权限 |

| AI 中心 | 共享配置 |
| --- | --- |
| <img src="docs/assets/readme/ai-center.png" alt="AI 中心" width="420"> | <img src="docs/assets/readme/shared-config.png" alt="共享配置" width="420"> |
| 内置 HuntianOS 企业本体分析与决策助手，展示职责与能力定义；模型沿用发起人配置 | 角色与授权：角色目录、资源登记与权限试算；截图不展示登录账号或凭据 |

| 应用中心（隔离验收示例） | 移动端官网 |
| --- | --- |
| <img src="docs/assets/readme/application-center.png" alt="应用中心运行台（隔离验收示例）" width="420"> | <img src="docs/assets/readme/website-home-mobile.png" alt="移动端官网" width="220"> |
| 自建应用运行台：固定发布版本的业务记录、待人工确认提案与业务动作表单；截图为隔离验收 fixture 的“复核订单应用”示例数据，非真实企业数据 | 390px 视口的官网布局 |

官网、登录、工作台与五中心截图于 2026-12-28 在固定开发环境现场采集；应用中心运行台截图取自同日的隔离浏览器验收（路由 fixture），不代表已连接生产后端。刷新方式见[截图素材说明](docs/assets/readme/README.md)。

## 技术栈

| 层次 | 技术选择 | 说明 |
| --- | --- | --- |
| 前端 | React `18.3.1`、TypeScript `5.9.3`、Vite `6.4.3` | 官网、登录与正式工作台业务包 |
| 工作台 | 官方 dsh `0.3.0-rc.4`、独立插件、esbuild `0.25.12` | 复用官方会话、模型设置与扩展槽，不修改官方核心 |
| 业务后端 | NestJS `12.1.3`、Fastify | 领域模块、接口、授权、校验与事务 |
| 数据访问 | Drizzle ORM `0.45.4` | 类型化查询、事务与版本化迁移 |
| 数据库与基础设施 | 自托管 Supabase（PostgreSQL、Auth、Storage） | 业务主数据库直接使用 Supabase PostgreSQL；pgvector 按需启用 |
| 运行时 | Node.js `>=24` | CI 使用 Node.js 24；当前本机开发环境使用 Node.js 26 |
| CI | GitHub Actions、Ubuntu 24.04、PostgreSQL 17 | 源码测试、数据库回归、构建与浏览器验收 |
| 部署 | Linux 单实例、Docker Compose | 腾讯云单实例已完成受控发布与只读核验；自动发布默认关闭，生产编排与 Compose 位于 `infra/tencent/` |

技术选型的完整依据、采用范围与按需组件见[技术栈基线 v0.1](docs/architecture/technology-stack.md)。

## 系统架构

```mermaid
flowchart LR
    U["浏览器<br/>官网 / 登录 / 工作台"]
    P["同源宿主代理<br/>3103"]
    API["NestJS + Fastify<br/>业务 API 3104"]
    DB[("Supabase PostgreSQL<br/>领域数据与迁移")]
    G[("Neo4j<br/>本体权威")]
    AUTH["Supabase Auth<br/>身份与会话"]
    ST["Supabase Storage<br/>文件与附件"]
    DSH["dsh 个人运行时<br/>独立容器 / HOME / 工作目录"]
    MODEL["外部模型 API<br/>或企业内部推理"]

    U --> P
    P --> API
    P --> DSH
    DSH --> API
    DSH --> MODEL
    API --> DB
    API --> G
    API --> AUTH
    API --> ST
```

后端按领域组织为模块化单体，dsh 的执行与适配保持独立边界。本体定义与关系以 Neo4j 为权威，业务事实、平台记录与版本引用按领域存储在 PostgreSQL。业务身份由 Supabase Auth 建立，业务授权由共享配置和当前人员实时判断；数据库使用受限应用角色和行级安全策略，特权凭据只由可信服务持有。

## 仓库结构

```text
.
├─ backend/                     NestJS + Fastify 业务 API
│  ├─ src/                      ontology / data / application / shared / ai / recognition / identity 等领域
│  ├─ migrations/               PostgreSQL 迁移
│  ├─ scripts/                  本地配置、迁移与验收脚本
│  └─ tests/                    领域、HTTP 与数据库测试
├─ frontend/
│  ├─ apps/website/             React 官网与登录
│  └─ packages/workbench/       正式工作台业务包
├─ integrations/dsh-workbench/  官方 dsh 插件、宿主代理与个人运行时
├─ docs/                        ADR、架构、开发记录、原型与验收证据
├─ scripts/                     固定开发环境的启动、停止与状态命令
├─ .github/workflows/ci.yml     GitHub Actions CI
├─ development.json             固定本地环境的端口与运行目录
└─ package.json                 仓库根命令入口
```

## 快速开始

### 前置条件

- Node.js `>=24` 与 npm。
- Windows 10/11 + PowerShell：当前固定开发启动器按 Windows 管理进程与运行目录。
- 可用的自托管 Supabase：PostgreSQL、Auth、Storage；本仓库不包含 Supabase 本身的部署。
- Docker Desktop + WSL2：个人 dsh 运行时、容器隔离和本机 Supabase 需要。

> 当前本地脚本会严格校验本机已有的 `supabase_db_metaontoos` 容器、`127.0.0.1:56422` 端口及固定工作目录。换一台机器部署时，请先按[固定本地开发环境](docs/development/local-environment.md)准备同类目标，并相应调整 `development.json` 与 `backend/scripts/local-target.mjs`；不要把脚本指向其他数据库。

### 安装依赖

```powershell
npm ci --prefix backend
npm ci --prefix frontend --ignore-scripts --no-audit --no-fund
npm ci --prefix integrations/dsh-workbench --ignore-scripts --no-audit --no-fund
```

### 首次初始化

在已有、已验证的 Supabase 目标上执行迁移：

```powershell
npm run configure:local --prefix backend
npm run migrate:local --prefix backend
npm run migrate:shared --prefix backend
npm run migrate:identity --prefix backend
npm run migrate:ai --prefix backend
npm run migrate:recognition --prefix backend
npm run migrate:data --prefix backend
npm run migrate:personal-ai --prefix backend
```

已配置 Supabase Auth Provider 时，初始化首个管理员：

```powershell
npm run auth:configure -- admin@MetaOntoOS.com
npm run auth:setup
```

密码由管理员本人在初始化页面设置。私有运行配置、数据库凭据、`vaultKey`、API Token 和 Supabase `service_role` 不得提交到仓库或发送给他人。

### 启动固定开发环境

在仓库根目录执行：

```powershell
npm run dev
npm run dev:status
```

常用地址：

- 官网：`http://127.0.0.1:3103/`
- 登录：`http://127.0.0.1:3103/login`
- 工作台：`http://127.0.0.1:3103/workbench`；未登录时跳转到登录页
- 业务 API：`http://127.0.0.1:3104/`；就绪检查为 `GET /health`

更新代码后使用 `npm run dev:restart`；`npm run dev:stop` 只停止由启动器登记且进程身份匹配的实例，并保留数据库和运行目录。

### 组件级开发

需要单独调试某个组件时，可分别启动：

```powershell
# 后端 API，默认 3104
npm start --prefix backend

# Vite 官网与登录，默认 5174
npm run dev --prefix frontend

# 官方 dsh 工作台，默认 3099
npm run setup --prefix integrations/dsh-workbench
npm start --prefix integrations/dsh-workbench
```

固定开发环境使用 3103/3104；5174 和 3099 主要用于独立设计、热更新和隔离验收，不替代日常入口。

## 配置与安全

### 私有运行配置

后端从 `METAONTOOS_API_CONFIG` 指向的 JSON 文件读取运行配置；未设置时使用 `backend/.local/runtime-config.json`。固定工作台的宿主通过 `METAONTOOS_ONTOLOGY_CONFIG` 读取同一份配置。

主要字段包括：

```json
{
  "databaseUrl": "postgres://metaontoos_ontology_app:...@127.0.0.1:56422/postgres",
  "apiToken": "<至少 32 字符的私有传输凭据>",
  "port": 3104,
  "workspaceId": "local-ontology",
  "operatorId": "local-operator",
  "vaultKey": "<43 字符的工作区加密密钥>",
  "webOrigin": "http://127.0.0.1:3103"
}
```

启用账号模式时还需要 `auth.url`、`auth.anonKey`、`auth.serviceRoleKey`、`auth.bootstrapEmail`、`auth.bootstrapTokenHash` 等字段。具体校验规则见 [backend/src/config.ts](backend/src/config.ts)。

### 安全边界

- `.local/`、`outputs/`、运行目录、浏览器认证入口、Cookie、dsh home 和密钥文件均不进入版本库。
- Supabase Auth 只证明登录身份；业务权限必须由共享配置、角色、授权范围和当前人员实时判断。
- `service_role`、数据库特权凭据和加密密钥只能由可信服务持有，不能进入浏览器包、模型提示、技能包或日志。
- 凭据在服务端以 AES-256-GCM 加密保存，浏览器只提交引用；凭据读取接口不返回明文。
- dsh 个人运行时使用独立容器、HOME 与工作目录；容器隔离不等于生产级沙箱，完整出口限制、磁盘配额与容量治理仍需另行实施。

## 开发与验证

| 范围 | 命令 | 说明 |
| --- | --- | --- |
| 固定环境 | `npm run dev`、`npm run dev:restart`、`npm run dev:status`、`npm run dev:stop` | 构建、启动、重启与状态检查 |
| 根脚本测试 | `npm run dev:test` | 启动器配置与进程管理测试 |
| 后端类型检查 | `npm run typecheck --prefix backend` | TypeScript 严格检查 |
| 后端领域测试 | `npm test --prefix backend` | 领域、HTTP 注入与配置测试 |
| 后端数据库测试 | `npm run test:db --prefix backend` | 真实读取、并发 CAS、历史不可变与 RLS |
| 数据中心只读核验 | `node --import ./node_modules/tsx/dist/loader.mjs scripts/verify-data-core.ts`（在 `backend/` 运行） | 真实目录、空表、末页、来源与消费者；核对数据及本体摘要不变 |
| 本体类型键迁移 | `npm run migrate:ontology:type-keys --prefix backend -- --dry-run --api-config=<config> --report=<report>` | 默认只读审计；`--apply --backup=<新文件>` 单事务迁移并复核，`--rollback=<备份>` 回退；备份含实例键，只写入忽略区，不兼容旧键构建，切换前须停旧写者 |
| 前端检查 | `npm run typecheck --prefix frontend`、`npm test --prefix frontend`、`npm run build --prefix frontend` | 类型、单元测试与生产构建 |
| dsh 集成检查 | `npm test --prefix integrations/dsh-workbench`、`npm run typecheck --prefix integrations/dsh-workbench` | 宿主、插件、网关与运行时测试 |
| 实际浏览器验收 | `npm run test:ontology --prefix integrations/dsh-workbench` 等 | 需要已启动的固定环境或隔离实例 |

数据库验收测试在有真实写入时需显式设置 `METAONTOOS_ACCEPTANCE_MUTATIONS=true`，并只使用生成的 UUID 工作区。测试结束应清理本次生成的数据，同时保留既有工作区、账号、Auth 用户和 Storage 对象；不要用重置数据库的方式简化验收。

## 持续集成

GitHub Actions 工作流位于 [`.github/workflows/ci.yml`](.github/workflows/ci.yml)，在 Pull Request、`main` 推送和手动触发时运行：

- 使用 actionlint 校验工作流；
- 安装三处锁定的 npm 依赖；
- 在一次性 PostgreSQL 17 服务上执行后端配置、类型检查、领域测试与数据库测试；
- 构建官网、官方 dsh 客户端与正式工作台；
- 运行独立原型、官网、登录、五中心导航和共享配置的浏览器回归。

CI 使用一次性数据库和虚构 fixture，不需要企业 Supabase 或真实模型密钥。工作流配置本身不等于托管 CI 已通过；提交后应核对对应 SHA 的运行结果。详见 [CI 说明](docs/development/ci.md)。

## 文档

- [文档索引](docs/README.md)
- [技术栈基线 v0.1](docs/architecture/technology-stack.md)
- [4 中心 + 1 共享功能架构 v0.1](docs/architecture/functional-architecture-v0.1.md) · [HTML 阅读版](docs/architecture/functional-architecture-v0.1.html)
- [本轮需求与设计状态](docs/architecture/overview.md)
- [固定本地开发环境](docs/development/local-environment.md)
- [腾讯云生产发布记录（2026-12-17）](docs/development/2026-12-17-tencent-production-release.md)
- [应用中心 v2：多绑定应用与版本化运行（2026-12-27）](docs/development/2026-12-27-application-center-v2.md)
- [生产路径开发约定](docs/development/production-workflow.md)
- [官方 dsh 工作台接入](integrations/dsh-workbench/README.md)
- [后端 API 与数据边界](backend/README.md)
- [前端工程说明](frontend/README.md)
- [原型目录](docs/prototypes/README.md)
- [ADR 目录](docs/adr/)
- [开发交付记录](docs/development/)
- [原型与浏览器验收](docs/prototypes/verification/)

关键设计决策已记录在 ADR 中，包括[独立平台与 dsh 的关系](docs/adr/0001-independent-platform-and-dsh.md)、[本体与数据主责边界](docs/adr/0008-ontology-data-responsibility-boundary.md)、[统一业务动作组织](docs/adr/0009-unified-business-action-coordination.md)、[语义条目独立发布](docs/adr/0010-independent-semantic-publication.md)和[dsh 主工作台](docs/adr/0013-dsh-primary-workbench.md)。

## 贡献约定

1. 从 `main` 创建分支，默认使用 `codex/<topic>` 命名；不要直接用未提交的并行工作树覆盖他人修改。
2. 业务功能按[生产路径开发约定](docs/development/production-workflow.md)同步实现前端、领域 API 与真实持久化；Mock 只用于隔离测试和独立原型。
3. 提交前运行受影响范围的类型检查、测试和构建；涉及真实浏览器交互时补充桌面与移动端验收。
4. 提交或合并后核对对应 SHA 的 CI；不强制推送、不绕过授权检查、不重置共享数据库或运行目录。
5. 发现凭据泄露、越权访问或数据完整性问题时，停止使用相关凭据并通过私有渠道联系维护者，不要在 Issue 或提交中粘贴秘密。

## 许可证

本仓库为私有项目，当前未附带开源许可证。未经项目所有者授权，不得复制、分发、再许可或用于商业用途。如需合作或授权，请联系项目维护者。
