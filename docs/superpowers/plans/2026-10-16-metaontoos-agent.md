# MetaOntoOS Agent Implementation Plan

> **For agentic workers:** Use subagent-driven-development for isolated implementation and requesting-code-review for the assembled change. The current user explicitly authorized creation and both UI entries after the plugin design was explained.

**Goal:** Register a usable MetaOntoOS dsh preset, expose the same built-in digital employee, and render replayable interactive charts with authorized ontology drilldown.

**Architecture:** Share one versioned JSON employee definition. Register the preset through public official extension points, inherit Standard and current platform policy, and read its real roster for the employee entry. Chart tools share the existing account/session binding and query the authorized ontology API; validated metadata drives React/SVG and public chat slots.

**Tech Stack:** dsh 0.2.1-alpha.2, Node >=24, React 18.3.1, TypeScript, existing NestJS/Drizzle/Supabase services.

**Spec:** `docs/superpowers/specs/2026-10-16-metaontoos-agent.md`.

## Global Constraints

- Preset ID `metaontoos`, display name `MetaOntoOS`; canonical definition `frontend/packages/workbench/src/contracts/metaontoos-agent.json`.
- Preserve original default model/preset, user-owned config, all business rows, existing home, and concurrent WIP.
- No official core edits, arbitrary HTML/JS execution, remote chart assets, or new chart library dependency.
- Platform business authorization remains enforced at each request; persona and preset selection confer no additional authority.
- User-provided/Agent-prepared chart values are explicitly unverified and have no generated business-detail targets.

## Task 1: Native preset registration

Files: `integrations/dsh-workbench/src/metaontoos-agent-preset.mjs`, relevant personal/legacy host and image-curation entrypoints, `test/metaontoos-agent-preset.test.mjs`.

Interface: export `registerMetaOntoOSPreset(ctx,{packageRoot})`; canonical JSON is read by this module. Preserve Standard's full raw child rows and append/replace only the scoped persona. Integrate the registered definition with published policy reconciliation rather than bypassing it.

- [x] First add behavior tests for selection, full child preservation, duplicate-owner conflict, retry/refresh, and unchanged default; run to observe missing implementation.
- [x] Implement public-registration path and attach lifecycle cleanup.
- [x] Run `node --test integrations/dsh-workbench/test/metaontoos-agent-preset.test.mjs integrations/dsh-workbench/test/dsh-runtime-*.test.mjs`.
- [x] Verify true native roster and composition activation in an isolated personal Docker runtime; commit only assigned files.

## Task 2: Built-in digital employee

Files: `contracts/employee-runtime.ts`, `src/employee-runtime-directory.ts`, `features/ai/employees/BuiltinEmployee.tsx`, `features/ai/AiHubPage.tsx`, employee CSS and focused tests. Main controller wires actual official RPC and workspace navigation in `src/client.tsx`.

Interfaces: optional `EmployeeRuntimeDirectory.presets(signal?)` resolves `EmployeeBuiltinPreset[]`, and `startPreset(id)` starts an official blank/new session. A builtin has `{id,name,description,config,available,message?}`. Runtime options accept `presetCatalog:()=>Promise<unknown>` and `startPreset:(id:string)=>Promise<void>|void`; account-generation checks apply before and after every await. No existing test/fallback runtime is required to implement these optional methods.

- [x] Add tests rejecting late account responses, unknown IDs, broken presets and double-click starts; preserve self-created employee forms.
- [x] Render the compact “平台内置” entry and read-only role, responsibilities, instructions, skills, model inheritance, and usable “开始对话”.
- [x] Run native-directory tests plus frontend employee suites and typecheck.
- [x] Commit only assigned files; report exact native navigation API requirements.

## Task 3: Authorized chart tools and durable renderer

Files: shared `contracts/agent-chart.mjs`, host `src/metaontoos-chart-host.mjs`, client `src/metaontoos-charts.tsx`, chart styles, `src/client.tsx`, object navigation module and `OntologyPage.tsx`, focused tests.

Interfaces: `validateAgentChart(value)` returns detached valid chart or throws; `ontologyChart(snapshot,{chart,metric,objectIds},readAt)` calculates server counts. `registerMetaOntoOSCharts(ctx,{config,origin,bindings})` registers `metaontoos_ontology_chart` and `metaontoos_show_chart`. `registerMetaOntoOSChartViews(ctx,{identityKey})` uses public chat slots and rereads valid persisted metadata. `#ontology-object=<encoded ID>` is the only chart detail target.

- [x] Add tests with hand-counted object properties/relations, invalid identities/targets, finite/size limits, aborted/revoked request and malformed replay data; observe failures.
- [x] Implement validator, bounded authenticated fetch and result metadata. Reuse `registerRecognitionHost` bindings.
- [x] Mount SVG charts and accessible table; use official turn-node data source to preserve completed answers outside hidden process rows.
- [x] Implement hash navigation retaining active edits and handling missing/denied object readback.
- [x] Run focused suites, full integration/frontend suites, both typechecks and platform build.

## Task 4: Integrated acceptance and local delivery

- [x] Code review assembled change against spec and authorization/replay boundaries; fix all important findings.
- [x] Build immutable image from explicit curated inputs; verify real roster and tool executions using a controlled provider and true backend/DB/containers.
- [x] Use browser interactions to verify preset view, builtin employee and session start, chart output, chart click, reload, 390px and light/dark presentation.
- [x] Preserve original workspace inventory and remove only generated isolated acceptance resources.
- [x] Integrate only this branch's commits into the selected main checkout, run the managed build/restart and verify exact served source/client/image plus actual 3103 UI.
- [x] Save sanitized acceptance evidence and concise usage documentation; final report only proven behavior and remaining material limitations.
