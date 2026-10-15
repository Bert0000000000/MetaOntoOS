# 本体对象目录与建模 Implementation Plan

> **For agentic workers:** Use subagent-driven-development for the data-service subtask, inline UI integration, and independent final review. Track progress below.

**Goal:** 将用户选择的对象目录与对象建模迁移到 React + TypeScript，在真实 dsh 内提供可评审的首版前端及本地 Mock 保存读回。

**Architecture:** `frontend/packages/workbench` 提供类型化模型、异步服务与 React 页面；插件通过现有 main 插槽加载，React 与官方基础组件由宿主 ModuleLoader 提供。旧原型保留独立入口；迁移存储与原型存储分开，显式导入后首页读取同一份模型。

**Tech Stack:** React 18.3.1、TypeScript 5.9.3、官方 dsh 0.2.1-alpha.2、esbuild 0.25.12、Node test、Playwright。

**Spec:** `docs/architecture/frontend-technology.md`、`docs/adr/0011-object-centered-ontology-workbench.md`、`docs/prototypes/ontology/workbench-coverage.md` 的 ONTO-02.01–04；用户 2026-10-15 选择“对象目录与对象建模”。

## Global Constraints

- 在独立工作区实施，不修改或终止其他工作区的服务、WIP、配置和数据库。
- 父子组织层级不继承属性、动作或规则。
- 页面复用宿主 React、官方 Button/Input/Modal 和统一 `--moo-color-*` 主题，不创建第二个 React 根或聊天输入。
- 始终显示“前端开发 · 示例数据”；保存与删除明确为本地模拟，未实现后端认证授权、发布或业务写。
- 新存储键为 `metaontoos-ontology-frontend-v1`；读取旧 `metaontoos-ontology-workbench-v2` 仅供显式导入，任何新写操作均不改旧键。
- 缺失存储使用固定示例；损坏/未知版本不能静默当作初始示例，保存失败不得显示成功。
- 对象 ID 稳定，编码唯一；禁止自父/循环；删除对象或属性必须检查当前定义与历史发布引用。
- 模型数据保留旧 schemaVersion 2 的全部定义及历史，不在迁移中删掉尚未迁移的业务内容。

## Task 1: 对象模型与异步 Mock 服务

**Files:** `frontend/packages/workbench/src/contracts/ontology.ts`、`src/mocks/ontology-seed.json`、`src/services/ontology-service.ts`、`tests/ontology-service.test.mjs`。

**Interfaces:**

```ts
export interface OntologyProperty {
  id: string; name: string; key: string; type: string; origin: string;
  required: boolean; description: string; example?: string; expression?: string;
  semanticId?: string; semanticIdVersion?: string;
  unitSemanticId?: string; unitSemanticIdVersion?: string;
  enumSemanticId?: string; enumSemanticIdVersion?: string;
  [key: string]: unknown;
}
export interface OntologyObject {
  id: string; name: string; key: string; parentId: string; description: string;
  identifier: string; lifecycle: string[];
  semanticRefs: { semanticId: string; version: string }[];
  properties: OntologyProperty[]; example?: string; [key: string]: unknown;
}
export interface OntologyModel {
  schemaVersion: 2;
  working: { objects: OntologyObject[]; relations: Record<string, unknown>[];
    actions: Record<string, unknown>[]; flows: Record<string, unknown>[];
    bindings: Record<string, unknown>[]; rules: Record<string, unknown>[];
    identityRules: Record<string, unknown>[]; valueRules: Record<string, unknown>[];
    [key: string]: unknown; };
  semantics: { items: { id: string; versions: { version: string; snapshot: Record<string, unknown> }[]; [key: string]: unknown }[]; [key: string]: unknown };
  releases: { version: string; snapshot: Record<string, unknown>; [key: string]: unknown }[];
  [key: string]: unknown;
}
export interface OntologySnapshot {
  schemaVersion: 1; revision: number; updatedAt: string;
  source: 'seed' | 'local' | 'imported'; model: OntologyModel;
}
export interface OntologyService {
  load(signal?: AbortSignal): Promise<OntologySnapshot>;
  save(model: OntologyModel, expectedRevision: number, signal?: AbortSignal): Promise<OntologySnapshot>;
  importPrototype(expectedRevision: number, signal?: AbortSignal): Promise<OntologySnapshot>;
}
export function createOntologyService(storage: Pick<Storage, 'getItem' | 'setItem'>): OntologyService;
export function createOntologySeed(): OntologyModel;
export function validateOntologyModel(model: OntologyModel): string[];
export function objectDependencies(model: OntologyModel, objectId: string): string[];
export function propertyDependencies(model: OntologyModel, objectId: string, propertyId: string): string[];
export const ONTOLOGY_STORAGE_KEY = 'metaontoos-ontology-frontend-v1';
```

- [x] 先写并运行失败测试，覆盖保存后新实例读回、旧存储保留、同修订并行覆盖阻断、损坏数据不回退、存储写失败、取消不写入。
- [x] 从本轮 `docs/prototypes/assets/ontology-state.js` 的 `createDemo()` 生成固定 JSON 示例，保留关系、语义、绑定、规则和历史发布。
- [x] 实现上述接口。读取与写入前验证 schema、标识唯一、父级、属性编码/类型/来源、生命周期重复、语义固定版本和全部已声明引用。允许编辑草稿说明为空，不执行规则或发布。
- [x] 删除校验覆盖子对象、关系、绑定、动作/流程、规则/识别/取值、对象身份属性与发布历史；调用 save 时复查前后模型，不能通过直接改数组绕过依赖。
- [x] 验证父级只组织归属，新子对象不会复制父属性；显式导入保留全部旧内容并写新键。
- [x] Run: `node --test frontend/packages/workbench/tests/ontology-service.test.mjs`。

## Task 2: React 页面与宿主接入

**Files:** workspace package/tsconfig、`features/ontology/OntologyPage.tsx`、`ObjectEditor.tsx`、`PropertyEditor.tsx`、`ontology.css`、插件 `client.tsx`/`client.mjs`、首页适配与 composer canvas。

- [x] 创建正式业务 workspace；React JSX 采用 classic transform，使插件只 externalize 宿主模块。
- [x] 对象树搜索保留父路径；对象内概览/属性页签，显示编码、标识、生命周期与固定版本语义。
- [x] 对象与属性编辑支持新建、修改、校验、保存、取消；保存失败保留输入。重载和切换中心保留未提交编辑缓冲；缓冲独立 sessionStorage，不自动改模型。
- [x] 属性支持文本、数值、整数、布尔、日期、日期时间、枚举、引用；来源/平台/推导分类、必填、说明、示例、语义/单位/枚举固定版本和推导说明。
- [x] 只读示例场景阻断写入。空状态、无搜索结果、加载失败和重试可操作；删除在确认层展示依赖，阻断有依赖的删除。
- [x] 保留“原型参考”入口。新页面为 ONTO main 插槽，其他中心保持原入口；首页 Mock 优先读取新键，旧模型只读回退。
- [x] 正式页面声明滚动容器与模态层；composer 对齐内容列、底部避让，模态打开暂时隐藏，关闭恢复官方草稿。
- [x] 前端 5175 代理到开发实例 3103，通过明确可配置的 loopback origin pair，继续拒绝异源登录。
- [x] Run: frontend 与 integration typecheck/build、服务测试。

## Task 3: 浏览器验证与交付

**Files:** `integrations/dsh-workbench/scripts/test-ontology-frontend-browser.mjs`、`verification/ontology-frontend/`、前端 README 与进度记录。

- [x] 在独立工作区启动官方 dsh 的 3103；不复用别人的 home、会话或浏览器状态，不发送模型消息。
- [x] 浏览器真实检查目录、搜索、父路径、新建子对象、修改对象、属性类型/语义、重复编码、循环阻断、删除依赖、无依赖删除、刷新读回与旧键保留。
- [x] 验证未保存缓冲、只读、空数据、损坏存储/重试与多页修订冲突。验证首页数量同步、其他中心与单一原生输入、模态退让、深浅主题和390px无横向溢出。
- [x] 保存本轮截图与无凭据报告。运行相关既有测试；独立 code review 后修复实质性问题。
- [x] 更新开发记录：本轮仅对象目录/建模首版前端，原型确认/架构共识不因本轮自动升级；不声称后端或完整本体已实现。

## Execution ledger

- Initial: source worktree `cb67823`；开发分支 `codex/ontology-object-modeling-20261015`。
- Ruling: 源工作区 3102 保持运行；独立开发工作区采用 3103/5175，避免占用 CI 的3101/5174。
- Ruling: 组织层级不引入继承，依照现有 ONTO-02 覆盖表；不新增架构决策。

- Task 1: complete; commits 335f074 / b38668f, service review and re-review passed.
- Task 2: complete; direct React object page, first-use migration, Web Locks and reviewed draft recovery (215dd83).
- Task 3: current acceptance passed: 425 source tests, 16 native ontology checks, 12 floating-input regressions, 4 home-state checks; final scoped review passed.
