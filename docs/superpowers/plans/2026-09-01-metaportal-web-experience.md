# MetaPortal Web Experience Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build a runnable MetaPortal that presents all fifteen module workbenches and four MVP journeys using clearly labelled demo projections, without creating business authority in the browser.

**Architecture:** A Vite React 19 app composes Refine v5, React Router and Ant Design around the balanced workbench shell. Refine resources, `dataProvider` and `accessControlProvider` consume tenant-scoped projections but never become authorization authority. Feature folders own module read-model adapters and pages; shared components own Evidence, Approval, Receipt, Availability and graph patterns.

**Tech Stack:** React 19, TypeScript strict, Vite, Refine v5 (`@refinedev/core`, `@refinedev/react-router`, `@refinedev/antd`), React Router, Ant Design, TanStack Query v5, Cytoscape.js, Vitest, React Testing Library, Playwright and axe.

**Spec:** `docs/superpowers/specs/2026-09-01-metaportal-web-experience-design.md`

## Global Constraints

- Routes use `/m01` through `/m15`; routes and hidden navigation are never authorization facts.
- Refine v5 packages use the React 19-compatible versions: `@refinedev/core@^5`, `@refinedev/react-router@^2`, `@refinedev/antd@^6` and `@tanstack/react-query@^5`.
- Ant Design is the common UI system. Cytoscape.js renders only graph projections and every graph has an accessible table fallback.
- Fixtures display `演示投影 / Demo projection`; no fixture or control represents a real ExecutionReceipt.
- Every module covers EMPTY, LOADING, ERROR and DEGRADED on mobile-360, tablet-768 and desktop-1280. Critical paths additionally cover DENIED, APPROVAL_REQUIRED, RECOVERING and CONFLICT.
- All fixture types include tenant scope. Never render secrets, tokens or raw sensitive payloads.

---

### Task 1: Bootstrap the typed Vite application

**Files:**
- Create: `apps/meta-portal/package.json`
- Create: `apps/meta-portal/index.html`
- Create: `apps/meta-portal/tsconfig.json`
- Create: `apps/meta-portal/vite.config.ts`
- Create: `apps/meta-portal/src/main.tsx`
- Create: `apps/meta-portal/src/app/App.tsx`
- Create: `apps/meta-portal/src/app/App.test.tsx`
- Create: `apps/meta-portal/src/styles/global.css`

**Interfaces:** Produces `App(): JSX.Element`, the browser root and `dev`, `build`, `test`, `typecheck`, `lint`, and `test:e2e` scripts.

- [ ] **Step 1: Write the failing root-render test**

```tsx
import { render, screen } from '@testing-library/react';
import { App } from './App';

test('renders the MetaPlatform application landmark', () => {
  render(<App />);
  expect(screen.getByRole('main')).toBeInTheDocument();
});
```

- [ ] **Step 2: Run the focused test**

Run: `npm run test -- src/app/App.test.tsx`  
Expected: FAIL because `./App` does not yet exist.

- [ ] **Step 3: Add configuration and the minimum implementation**

```tsx
export function App() {
  return <main aria-label="MetaPlatform" />;
}
```

- [ ] **Step 4: Verify the focused test and production build**

Run: `npm run test -- src/app/App.test.tsx` and `npm run build`  
Expected: both commands exit 0.

- [ ] **Step 5: Commit**

Run: `git add apps/meta-portal && git commit -m "feat(frontend): scaffold metaportal application"`

### Task 2: Implement the balanced workbench shell and authorized routing

**Files:**
- Create: `apps/meta-portal/src/app/routes.tsx`
- Create: `apps/meta-portal/src/app/WorkbenchShell.tsx`
- Create: `apps/meta-portal/src/app/WorkbenchShell.test.tsx`
- Create: `apps/meta-portal/src/shared/contracts/navigation.ts`
- Create: `apps/meta-portal/src/shared/contracts/projection.ts`

**Interfaces:** Consumes `App`. Produces Refine `resources`, `moduleRoutes: ModuleRoute[]`, `WorkbenchShell`, `AvailabilityState`, a read-only `dataProvider` and an `accessControlProvider` backed by authorized projections.

- [ ] **Step 1: Write the failing navigation test**

```tsx
test('renders only navigation present in the authorized projection', () => {
  render(<WorkbenchShell modules={['m02', 'm03']}><div>content</div></WorkbenchShell>);
  expect(screen.getByRole('link', { name: '任务与运行中心' })).toBeVisible();
  expect(screen.queryByRole('link', { name: '本体中心' })).not.toBeInTheDocument();
});
```

- [ ] **Step 2: Run it**

Run: `npm run test -- src/app/WorkbenchShell.test.tsx`  
Expected: FAIL because the shell does not exist.

- [ ] **Step 3: Implement route metadata and shell**

```ts
export type AvailabilityState = 'AVAILABLE' | 'READ_ONLY' | 'WAITING_RECOVERY' | 'ACTIONS_PAUSED' | 'UNAVAILABLE';
export type ModuleRoute = { id: `m${string}`; path: `/${string}`; label: string };
```

Render `<Refine>` inside `BrowserRouter`, Ant Design `ConfigProvider` and Ant Design `App`. Refine resource metadata defines all M01–M15 labels, paths and feature imports; the customised responsive shell renders authorized navigation, `<main>` and contextual `<aside>`.

- [ ] **Step 4: Verify shell tests**

Run: `npm run test -- src/app/WorkbenchShell.test.tsx src/app/App.test.tsx`  
Expected: PASS.

- [ ] **Step 5: Commit**

Run: `git add apps/meta-portal/src/app apps/meta-portal/src/shared/contracts && git commit -m "feat(frontend): add authorized workbench shell"`

### Task 3: Create demo projection adapters and shared states

**Files:**
- Create: `apps/meta-portal/src/mocks/demoProjection.ts`
- Create: `apps/meta-portal/src/shared/contracts/page-state.ts`
- Create: `apps/meta-portal/src/shared/contracts/object.ts`
- Create: `apps/meta-portal/src/shared/components/DemoProjectionBadge.tsx`
- Create: `apps/meta-portal/src/shared/components/PageState.tsx`
- Create: `apps/meta-portal/src/shared/components/PageState.test.tsx`

**Interfaces:** Produces `PageState<T>`, `ObjectSummary`, `DemoProjection`, `PageState({ state })`.

- [ ] **Step 1: Write failing state-render tests**

```tsx
test.each(['empty', 'loading', 'error', 'degraded'] as const)('renders %s', (kind) => {
  render(<PageState state={{ kind }} />);
  expect(screen.getByTestId(`page-state-${kind}`)).toBeVisible();
});
```

- [ ] **Step 2: Run and verify RED**

Run: `npm run test -- src/shared/components/PageState.test.tsx`  
Expected: FAIL because `PageState` is missing.

- [ ] **Step 3: Implement discriminated read states and projection badge**

```ts
export type PageState<T> =
  | { kind: 'ready'; data: T }
  | { kind: 'empty' | 'loading' | 'error' | 'degraded' | 'denied' | 'approval-required' | 'recovering' | 'conflict'; reason?: string };
```

`DemoProjection` contains `tenantId`, `asOf` and `demoProjection: true`; the Refine `dataProvider` implements only `getList`, `getOne` and `getMany`, rejecting mutation methods with a visible non-authoritative demo error.

- [ ] **Step 4: Verify GREEN**

Run: `npm run test -- src/shared/components/PageState.test.tsx`  
Expected: PASS.

- [ ] **Step 5: Commit**

Run: `git add apps/meta-portal/src/mocks apps/meta-portal/src/shared && git commit -m "feat(frontend): add projection state contracts"`

### Task 4: Implement reusable object and governance visual patterns

**Files:**
- Create: `apps/meta-portal/src/shared/components/ObjectListPage.tsx`
- Create: `apps/meta-portal/src/shared/components/ObjectDetailPage.tsx`
- Create: `apps/meta-portal/src/shared/components/EvidencePanel.tsx`
- Create: `apps/meta-portal/src/shared/components/DiffPanel.tsx`
- Create: `apps/meta-portal/src/shared/components/ApprovalTimeline.tsx`
- Create: `apps/meta-portal/src/shared/components/AvailabilityPanel.tsx`
- Create: `apps/meta-portal/src/shared/components/ReceiptPanel.tsx`
- Create: `apps/meta-portal/src/shared/components/ObjectDetailPage.test.tsx`

**Interfaces:** Consumes `ObjectSummary`, `PageState` and `AvailabilityState`. Produces reusable list/detail pages that accept read models and action descriptors.

- [ ] **Step 1: Write a failing detail-tab test**

```tsx
test('keeps evidence and audit separate tabs', async () => {
  render(<ObjectDetailPage detail={fixture} />);
  await userEvent.click(screen.getByRole('tab', { name: 'Evidence' }));
  expect(screen.getByText(fixture.evidence[0].digest)).toBeVisible();
  expect(screen.queryByText('Audit event')).not.toBeVisible();
});
```

- [ ] **Step 2: Run and verify RED**

Run: `npm run test -- src/shared/components/ObjectDetailPage.test.tsx`  
Expected: FAIL because the detail component is absent.

- [ ] **Step 3: Implement standard object tabs and strict separation**

Render summary, relations, version/Diff, Evidence, impact, audit, recovery and allowed actions in that order. `ReceiptPanel` requires a `verifiedReceipt` model; when unavailable it renders an explicit no-receipt state.

- [ ] **Step 4: Verify GREEN**

Run: `npm run test -- src/shared/components/ObjectDetailPage.test.tsx`  
Expected: PASS.

- [ ] **Step 5: Commit**

Run: `git add apps/meta-portal/src/shared/components && git commit -m "feat(frontend): add object governance patterns"`

### Task 5: Deliver all M01–M15 workbench routes

**Files:**
- Create: `apps/meta-portal/src/features/moduleCatalog.ts`
- Create: `apps/meta-portal/src/features/ModuleWorkbenchPage.tsx`
- Create: `apps/meta-portal/src/features/ModuleWorkbenchPage.test.tsx`
- Create: `apps/meta-portal/src/features/m01/index.tsx` through `apps/meta-portal/src/features/m15/index.tsx`
- Create: `apps/meta-portal/src/features/m01/demo.ts` through `apps/meta-portal/src/features/m15/demo.ts`

**Interfaces:** Consumes routing and common patterns. Produces a workbench/list route and object-detail route for every module.

- [ ] **Step 1: Write a failing parameterized coverage test**

```tsx
test.each(['m01','m02','m03','m04','m05','m06','m07','m08','m09','m10','m11','m12','m13','m14','m15'])('%s exposes its title', (id) => {
  render(<ModuleWorkbenchPage module={catalog[id]} />);
  expect(screen.getByRole('heading', { name: catalog[id].label })).toBeVisible();
});
```

- [ ] **Step 2: Run and verify RED**

Run: `npm run test -- src/features/ModuleWorkbenchPage.test.tsx`  
Expected: FAIL because catalog and page are missing.

- [ ] **Step 3: Implement the complete module catalog and feature entry points**

Map M01 personal center; M02 task/runtime; M03 artifacts/approval; M04 applications; M05 employees; M06 ontology; M07 skills; M08 MCP; M09 actions/workflows; M10 data/knowledge; M11 memory; M12 identity/permissions; M13 tenant/configuration; M14 hosts/deployment; M15 operations/audit. Each feature supplies tenant-scoped demo summaries, detail models and every shared page state.

- [ ] **Step 4: Verify coverage**

Run: `npm run test -- src/features/ModuleWorkbenchPage.test.tsx`  
Expected: 15 passing cases.

- [ ] **Step 5: Commit**

Run: `git add apps/meta-portal/src/features && git commit -m "feat(frontend): add all module workbenches"`

### Task 6: Add specialised runtime, governance and graph surfaces

**Files:**
- Create: `apps/meta-portal/src/features/m02/RunDetailPage.tsx`
- Create: `apps/meta-portal/src/features/m03/ApprovalDetailPage.tsx`
- Create: `apps/meta-portal/src/features/m05/EmployeeAssemblyPage.tsx`
- Create: `apps/meta-portal/src/features/m06/OntologyReleasePage.tsx`
- Create: `apps/meta-portal/src/features/m09/OrchestrationPlanPage.tsx`
- Create: `apps/meta-portal/src/features/m10/LineagePage.tsx`
- Create: `apps/meta-portal/src/features/m11/MemoryLifecyclePage.tsx`
- Create: `apps/meta-portal/src/features/m14/HostMatrixPage.tsx`
- Create: `apps/meta-portal/src/features/m15/ReleaseDecisionPage.tsx`
- Create: `apps/meta-portal/src/shared/graph/GraphProjection.tsx`
- Create: `apps/meta-portal/src/shared/graph/GraphProjection.test.tsx`

**Interfaces:** Produces dedicated pages for Run checkpoints, approvals, dynamic employee TTL, SHACL/release, plan-vs-run, lineage, memory lifecycle, host matrix and GA status.

- [ ] **Step 1: Write a failing graph fallback test**

```tsx
test('provides a structured relation table with a graph projection', () => {
  render(<GraphProjection nodes={nodes} edges={edges} />);
  expect(screen.getByRole('table', { name: '关系明细' })).toBeVisible();
});
```

- [ ] **Step 2: Run and verify RED**

Run: `npm run test -- src/shared/graph/GraphProjection.test.tsx`  
Expected: FAIL because `GraphProjection` is missing.

- [ ] **Step 3: Implement specialised pages and dynamic graph adapter**

Cytoscape loads only for desktop/tablet graph rendering; the table stays visible at all widths and no graph edit handler exists. M15 distinguishes deployed, observing, rolled back and `GA PASSED` without deriving release truth from fixtures.

- [ ] **Step 4: Verify GREEN**

Run: `npm run test -- src/shared/graph/GraphProjection.test.tsx`  
Expected: PASS.

- [ ] **Step 5: Commit**

Run: `git add apps/meta-portal/src/features apps/meta-portal/src/shared/graph && git commit -m "feat(frontend): add runtime governance graph surfaces"`

### Task 7: Implement MVP1–MVP4 guided journeys

**Files:**
- Create: `apps/meta-portal/src/features/journeys/Mvp1OrderInsightPage.tsx`
- Create: `apps/meta-portal/src/features/journeys/Mvp2ContractReviewPage.tsx`
- Create: `apps/meta-portal/src/features/journeys/Mvp3OntologyFactoryPage.tsx`
- Create: `apps/meta-portal/src/features/journeys/Mvp4OntologyOperationsPage.tsx`
- Create: `apps/meta-portal/src/features/journeys/journeys.test.tsx`

**Interfaces:** Consumes shared Evidence, Approval, Diff and Receipt patterns. Produces read-only guided routes at `/journeys/mvp1` through `/journeys/mvp4`.

- [ ] **Step 1: Write a failing MVP1 separation test**

```tsx
test('shows an action plan before approval and not a receipt', () => {
  render(<Mvp1OrderInsightPage />);
  expect(screen.getByText('ActionPlan')).toBeVisible();
  expect(screen.queryByText('ExecutionReceipt')).not.toBeInTheDocument();
});
```

- [ ] **Step 2: Run and verify RED**

Run: `npm run test -- src/features/journeys/journeys.test.tsx`  
Expected: FAIL because the journey page is missing.

- [ ] **Step 3: Implement all journey timelines**

MVP1: order evidence → insight → ActionPlan → approval → controlled execution placeholder. MVP2: document → evidence span → risk report → legal DecisionRecord. MVP3: source → OntologyProposal → SHACL/impact → review → release/Jena projection. MVP4: drift → maintenance proposal → regression → approval → publish/rollback → memory/recovery.

- [ ] **Step 4: Verify GREEN**

Run: `npm run test -- src/features/journeys/journeys.test.tsx`  
Expected: PASS for all four journeys.

- [ ] **Step 5: Commit**

Run: `git add apps/meta-portal/src/features/journeys && git commit -m "feat(frontend): add mvp journey demonstrations"`

### Task 8: Add localisation, responsive styles and accessibility checks

**Files:**
- Create: `apps/meta-portal/src/app/i18n.ts`
- Create: `apps/meta-portal/src/app/i18n.test.ts`
- Create: `apps/meta-portal/src/styles/tokens.css`
- Create: `apps/meta-portal/src/styles/workbench.css`
- Create: `apps/meta-portal/src/tests/a11y.test.tsx`

**Interfaces:** Produces `t(key, locale)`, `Locale = 'zh-CN' | 'en-US'`, semantic tokens and responsive workbench rules.

- [ ] **Step 1: Write a failing locale fallback test**

```ts
test('falls back to Chinese for an unknown locale', () => {
  expect(t('navigation.runtime', 'unknown' as Locale)).toBe('任务与运行中心');
});
```

- [ ] **Step 2: Run and verify RED**

Run: `npm run test -- src/app/i18n.test.ts`  
Expected: FAIL because the translation module is missing.

- [ ] **Step 3: Implement locale messages, CSS tokens and axe coverage**

Use semantic status/risk tokens, reduced-motion media queries and 360/768/1280 layout breakpoints. Axe tests cover the shell, module page, approval timeline and graph fallback; all interactive controls have an accessible name.

- [ ] **Step 4: Verify GREEN**

Run: `npm run test -- src/app/i18n.test.ts src/tests/a11y.test.tsx`  
Expected: PASS with no axe violations.

- [ ] **Step 5: Commit**

Run: `git add apps/meta-portal/src/app apps/meta-portal/src/styles apps/meta-portal/src/tests && git commit -m "feat(frontend): add responsive accessible localization"`

### Task 9: Add browser coverage and run full verification

**Files:**
- Create: `apps/meta-portal/playwright.config.ts`
- Create: `apps/meta-portal/e2e/navigation.spec.ts`
- Create: `apps/meta-portal/e2e/journeys.spec.ts`
- Create: `apps/meta-portal/e2e/states.spec.ts`
- Modify: `apps/meta-portal/package.json`

**Interfaces:** Consumes complete routes and fixture presentation states. Produces browser evidence for M01–M15, MVP1–MVP4 and representative denied/approval/degraded states.

- [ ] **Step 1: Write the failing navigation browser test**

```ts
test('visits every module workbench', async ({ page }) => {
  for (const module of ['m01','m02','m03','m04','m05','m06','m07','m08','m09','m10','m11','m12','m13','m14','m15']) {
    await page.goto(`/${module}`);
    await expect(page.locator('main')).toBeVisible();
  }
});
```

- [ ] **Step 2: Run and verify RED**

Run: `npm run test:e2e -- e2e/navigation.spec.ts`  
Expected: FAIL because Playwright configuration is missing.

- [ ] **Step 3: Configure Playwright and add browser journeys**

Vite is started through Playwright's web-server configuration. Cover M01–M15 navigation, four MVP routes, and denied, approval-required, degraded, recovering and conflict states without using a real service.

- [ ] **Step 4: Run the complete verification set**

Run: `npm run typecheck && npm run lint && npm run test && npm run build && npm run test:e2e`  
Expected: all commands exit 0.

- [ ] **Step 5: Commit**

Run: `git add apps/meta-portal && git commit -m "test(frontend): verify metaportal web experience"`

## Plan Self-Review

- Spec coverage: Tasks 1–2 deliver the app shell and routes; Tasks 3–4 deliver states and governance visual patterns; Tasks 5–6 cover M01–M15 and special surfaces; Task 7 covers every MVP; Tasks 8–9 cover responsive, language, accessibility, browser navigation and build evidence.
- Placeholder scan: Every task identifies exact files, a behaviour-specific failing test, a RED command, implementation content, a GREEN command and a scoped commit.
- Type consistency: `PageState<T>`, `AvailabilityState`, module route metadata and tenant-scoped demo projections are defined before feature pages consume them.
