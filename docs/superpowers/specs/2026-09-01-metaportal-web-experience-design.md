# MetaPortal 全量 Web 体验设计

**状态：** 已确认，待实施计划审阅  
**日期：** 2026-09-01  
**范围：** MetaPlatform 的管理、查看、确认与运维 Web 前端；覆盖 PI-0 至 PI-6、M01 至 M15 与 MVP1 至 MVP4 的可浏览演示体验。  
**不替代：** 员工宿主交互界面、Employee Runtime、审批/授权/本体/业务数据的服务端权威。

## 1. 目标与范围

在绿地仓库中建立一个真实可运行的 MetaPortal 前端工程。用户可从统一工作台进入全部 15 个模块、切换页面、浏览对象详情、Evidence、Diff、图谱、审批、恢复与降级状态，并完成四条 MVP 演示旅程。

页面实现严格消费授权投影。尚未存在的 REST 服务以显式标识的演示投影替代，且所有演示数据都位于单独的适配器层；它们不构成业务事实、审批结论、运行状态或执行回执。服务端接口到位后，以每模块的登记接口替换适配器，不改变页面领域边界。

本阶段不建设通用聊天客户端，不复制宿主私有对话或思维链，不尝试在浏览器内创建 Run、Lease、员工、审批或本体的第二权威，也不将演示流程表述为 Feature Done、PI Exit 或 GA 证据。

## 2. 技术与目录

前端固定使用 React 19、TypeScript strict、Vite、Refine v5、React Router、Ant Design、TanStack Query v5、Cytoscape.js、Vitest、React Testing Library、Playwright 与 axe。Refine 使用 `@refinedev/core`、`@refinedev/react-router` 与 `@refinedev/antd`，将已授权模块映射为 resources，并通过 `dataProvider` 与 `accessControlProvider` 消费投影；它不替代服务端的授权判定。Ant Design 是唯一的通用组件体系；Cytoscape.js 仅加载到本体、血缘、Run/SubRun 委托、依赖与影响图页面。

```text
apps/meta-portal/
  public/                         static assets
  src/app/                        bootstrap, Refine providers, route tree, layout, theme, i18n
  src/features/m01/ … src/features/m15/
                                  module-owned page and projection adapters
  src/features/journeys/          MVP1–MVP4 guided experiences
  src/shared/components/          evidence, diff, approval, receipt, availability and object patterns
  src/shared/contracts/           typed read models and route-state contracts
  src/shared/graph/               Cytoscape renderer and accessible structured fallback
  src/mocks/                      clearly labelled demo projections and simulated transport
  src/tests/                      unit, component, accessibility and browser tests
```

The `app` layer owns only Refine provider composition, route composition, locale, theme and selected tenant/user/availability projections. Each feature owns its own page definitions and maps a registered UI surface to typed read models. `shared` contains reusable visual patterns, never module-specific lifecycle authority.

## 3. 信息架构与页面地图

The desktop baseline is the confirmed balanced workbench: a left navigation rail generated from authorized projections, central page workspace, and a right contextual panel for capability availability, related Evidence and links. At 360–767px it becomes a single-column task flow; at 768–1279px it becomes a two-column context view; at 1280px and above it retains the three-area workbench.

| Iteration | Page domains and notable surfaces |
| --- | --- |
| PI-0 | dynamic navigation, role workbench, object list/detail frame, Evidence/Diff/Approval/Receipt patterns, responsive and bilingual baseline |
| PI-1 | M01 profile and preferences; M02 WorkItem/Run/SubRun/Lease/Checkpoint/DLQ; M03 Artifact/Evidence/ActionPlan/Approval/Decision/Receipt; MVP1 order insight to controlled action |
| PI-2 | M04 applications/templates/output; M07 skills/capabilities; M08 MCP services and apps; M14 host capability matrix; marketplace publisher, review, installation and rollback views |
| PI-3 | M10 data/knowledge/source spans/lineage; M09 Action/workflow/orchestration; plugin sandbox; MVP2 contract review and DecisionRecord |
| PI-4 | M06 ontology proposal/SHACL/impact/release/Jena projection; M05 employee versions/assembly/temporary instances; MVP3 ontology factory |
| PI-5 | M11 memory lifecycle; M15 telemetry/audit/incident/recovery; degradation and disconnected-cell surfaces; MVP4 ontology operations |
| PI-6 | M13 tenant/configuration; M14 deployment bundles and environments; M15 host-by-topology evidence matrix, release observation, rollback and GA decision views |

Every module receives a list surface, an object-detail surface and module-specific lifecycle/action surfaces. Object details use a consistent tab sequence: summary, relations, version or Diff, Evidence, impact, audit, recovery and allowed actions. Module-specific pages may add only projections of objects owned elsewhere, linked back to their authoritative module.

## 4. Core interaction contracts

### 4.1 Availability and authorization

Navigation is built from UserContextProjection, EmployeeProjection, CapabilityCatalog and AvailabilityProjection. A hidden menu never indicates authorization. Each page describes the current tenant and projection timestamp; all protected reads and writes require service-side reauthorization when services are introduced.

The shared availability pattern communicates exactly five states: `AVAILABLE`, `READ_ONLY`, `WAITING_RECOVERY`, `ACTIONS_PAUSED` and `UNAVAILABLE`. It displays reason, start time, affected scope, allowed operations, alternative surface, recovery progress and notification action. A disabled action explains why without leaking unseen resources.

### 4.2 Evidence, decisions and side effects

Evidence cards show type, source title, fixed version/Digest, span, authorization watermark, withdrawal risk and view permission. Diff views distinguish add, remove, modification, semantic breaking change, permission change and affected objects. AI suggestion, deterministic validation and human decision use separate visual treatments.

Approval and action pages use the sequence `preflight → impact → evidence → approval → confirmation → execution result`. ActionPlan, Approval/Decision and ExecutionReceipt are separate typed views. Receipt UI only renders data received from an execution-result adapter; no simulated-success control is named or styled as a Receipt.

### 4.3 Graphs and fallbacks

Graph pages render the currently supplied projection in Cytoscape.js and expose an equivalent keyboard-accessible relation table plus structured export. They do not write to Jena or use graph nodes as editable business authority. On small screens the relation table is the default presentation.

## 5. Demo projection and future API boundary

All feature reads go through named adapters, for example `getRunDetail`, `getArtifactDetail`, `getOntologyReleaseDetail` and `getDeploymentEvidenceMatrix`. These adapters implement the read side of Refine's `dataProvider`; the route resource definitions and `accessControlProvider` consume only authorized projection metadata. An adapter returns a versioned, tenant-scoped read model or a typed state result (`empty`, `denied`, `approval-required`, `degraded`, `recovering`, `error`).

The initial implementation uses deterministic fixture data tagged `demoProjection: true`, a visible demo-data badge and no network write endpoint. Later adapters bind to Interface Registry UI/REST contracts and preserve these read model boundaries. The only UI mutations allowed in the initial demo are local presentation preferences such as selected navigation item, locale, density and temporary filters.

## 6. Quality and verification

Each page must render EMPTY, LOADING, ERROR and DEGRADED at mobile-360, tablet-768 and desktop-1280. Critical paths additionally cover OFFLINE, APPROVAL_REQUIRED, DENIED, RECOVERING and CONFLICT. Strings are externalized for simplified Chinese and English; machine identifiers, Digests, RID/IRI, versions and evidence spans are never translated.

The test pyramid is:

- unit tests for route guards, typed availability mapping, formatter behavior and demo adapter contracts;
- component tests for each shared pattern and module page state;
- automated axe checks and keyboard focus tests for shared shells, dialogs, tables and graph fallbacks;
- Playwright browser journeys for navigation across M01–M15 and MVP1–MVP4, including at least one denied, approval-required and degraded state.

Build verification requires type-check, lint, unit tests, production build and browser-test evidence. Passing UI checks demonstrate only the frontend presentation contract; they cannot substitute for interface, security, recovery or business E2E Gates.

## 7. Delivery sequence

1. Scaffold the app and shared workbench with test harness, typed projection adapter and responsive/i18n baseline.
2. Implement all M01–M15 list/detail routes with a shared object-page pattern and module-specific demo projections.
3. Add four MVP journey pages, Evidence/Diff/Approval/Receipt flows and Cytoscape-based graph surfaces.
4. Add availability, offline/recovery, denied and conflict states, then complete accessibility and browser coverage.
5. Run the app locally, verify the rendered UI, then bind each page to its real service contract as backend modules become available.

## 8. Design constraints

- No page adds objects, permissions, lifecycle states or service interfaces absent from the product, ADR and Interface Registry sources.
- Frontend routing uses `/m01` through `/m15`; leaf route names remain compatible with future registry entries.
- Tenant switch clears previous-tenant selection and cached projection state.
- Secrets, tokens and raw sensitive payloads are never rendered or placed in fixtures.
- High-risk controls are never preselected, never silently retried and never bypass unavailable, revoked, expired or approval-required states.
