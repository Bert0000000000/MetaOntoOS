# File-assisted ontology recognition implementation plan

> **For agentic workers:** Use subagent-driven-development task by task, with a scoped review after each task. Use checkbox steps and preserve unrelated work.

**Goal:** Deliver both the creation-area document upload path and the existing dsh conversation attachment path, producing persisted, auditable ontology candidates that users can edit and adopt into model drafts.

**Architecture:** Extend the existing NestJS/Fastify + Drizzle + Supabase PostgreSQL service with bounded private attachments, parsed documents and recognition tasks. A dsh plugin supplies inference using the configured model and controlled conversation tools. React owns upload, preview, candidate selection/editing and adoption; official conversation UI remains the Agent entrance.

**Tech Stack:** Existing pinned TypeScript/React/dsh runtime, Node 24, PostgreSQL with forced RLS. Add maintained Node document parsers pinned in the backend lockfile; no browser AI credentials or Python runtime requirement.

**Spec:** `docs/superpowers/specs/2026-10-15-file-assisted-ontology-recognition-design.md`.

## Global constraints and implementation rulings

- Worktree: `C:/Users/houuu/.codex/worktrees/ontology-file-recognition/MetaPlatform-Ontology`, based on `3fec832`. Source checkout WIP, its home and running services are preserved.
- Both entrances are required: creation-area “上传文档识别” alongside manual creation; Agent uses official conversation attachments and existing composer.
- First release supports `.xlsx`, `.csv`, `.docx` and text-extractable `.pdf`; empty/scanned PDF returns a clear unsupported-content error. No OCR or business-record import.
- Use one configured Agent for the Agent route. Workflow and Team are optional orchestration extensions, not prerequisites for this feature.
- Each file is at most 8 MiB, at most 4 files and at most 16 MiB combined per task. Bound archive expansion, sheets, cells, extracted text and AI prompt size; reject unsupported/corrupt/encrypted inputs explicitly. Preserve source locators and disclose preview/sample limits.
- Store bounded original bytes in private, workspace-scoped PostgreSQL attachment rows for this first release. This avoids requiring new external credentials; no raw bytes are included in ordinary task responses. Existing Auth/Storage records stay unchanged.
- Parsers extract content; statistics use code; actual model inference proposes business definitions. No heuristic/mock fallback advertised as AI. Missing model configuration leaves parsing usable and returns an actionable inference-unavailable response.
- Reuse existing workspace transaction locking, shared authorization and identity-session checks, immutable publication rules and model history. Adopt selected candidates atomically with revision and request-id checks; user edits are validated server-side.
- Candidate output contains objects, their properties, optional relations and semantic suggestions, evidence and open questions. No automatic publishing or model-wide replacement.
- Authentication travels from a verified platform session, never model-supplied workspace/principal/cookie arguments. Agent bindings are exact-session scoped and revocable; local mode remains bound to the configured operator/workspace.
- Secrets remain in private service configuration. Never print them. Run mutating acceptance only in UUID-scoped test workspaces; no reset or cleanup of unrelated data/processes.
- Normal integration follows production-workflow.md: validate, review, integrate without overwriting WIP, push authorized main and verify exact-head CI where feasible. Do not restart unrelated services.

## Task 1: Parsing, durable recognition tasks, HTTP API and adoption

**Own files:** new `backend/src/recognition/` modules and tests, recognition SQL migration and runner, backend package/lock updates; shared contract `frontend/packages/workbench/src/contracts/recognition.ts`; minimal integration in `backend/src/app.ts`, `config.ts`, ontology repository and schema as needed.

**Interfaces:** Publish `RecognitionService` in the shared contract and export `RecognitionAnalyzer` from the backend. The analyzer receives a parsed task plus a current ontology snapshot and AbortSignal, returns validated candidate data plus actual model/execution metadata. `createApp(config, {recognitionAnalyzer?})` supports injection for isolated tests; absent production analyzer fails explicitly, Task 2 supplies the real bridge.

HTTP resources under `/api/ontology/recognition`: `GET /tasks`, `POST /tasks` (files `{name,base64}`, entry upload/conversation), `GET /tasks/:id`, `POST /tasks/:id/analyze`, `POST /tasks/:id/candidates` (validated Agent result), `POST /tasks/:id/cancel`, `POST /tasks/:id/adopt`. Service method names and types in the contract are the source of truth for later tasks. Keep actor context out of all caller-controlled DTOs. Use handler identity for read/write guard classification.

- [ ] Write parser/domain tests first: real generated XLSX, quoted UTF-8 CSV, DOCX/PDF extraction, source coordinates, sample accounting, archive limits, unsupported extensions and malformed bytes. Run `node backend/node_modules/tsx/dist/cli.mjs --test backend/tests/recognition*.test.ts` and confirm the missing implementation fails.
- [ ] Implement bounded decoding/parsing and deterministic table profiling. Preserve exact bytes and file hashes; expose only bounded previews. Validate model results and evidence against parsed files/ranges. Distinguish unsupported, parse failure, inference failure, cancellation, conflict and interrupted runs.
- [ ] Add forced-RLS attachment/task tables and explicit migration runner. Add repository transactions for create/read/update, analysis begin/settlement/cancel and atomic selected-candidate adoption with immutable audit results. Preserve unrelated model fields and published history; reject overwrite, reference and code conflicts. Replayed identical adoption returns its stored result; changed payload using the same request id is rejected.
- [ ] Mount protected API and analyzer injection. Persist running state before provider I/O; do not hold a DB transaction during inference. Failed or cancelled analysis keeps original files; stale settlements cannot replace newer/cancelled results.
- [ ] Add real PostgreSQL/API tests using isolated UUID workspaces and explicit migration; test persistence across repository instances, forced RLS, permissions/revocation, oversized inputs, cancel/late results, model concurrency, invalid candidates and adoption retry. No normal-workspace mutations.
- [ ] Run backend typecheck, scoped tests and baseline domain/modeling tests. Commit only this task's files. Write a task report with exported interfaces, migration command, test evidence and any limitations.

## Task 2: dsh inference bridge, native conversation tools and protected proxy

**Own files:** new `integrations/dsh-workbench/src/recognition-*.mjs`, integration tests, minimal host/client registration and ontology proxy changes; new backend analyzer transport if required, production configuration plumbing and task-scoped tests. Read Task 1 contract before editing.

**Interfaces:** Consume Task 1 `RecognitionAnalyzer` and public API; register a bounded, bearer-authenticated loopback inference route backed by the actual configured dsh model. Add native tools for reading current-session attached files, querying ontology, creating/retrieving recognition tasks, and submitting candidates. Tool names begin `ontology_recognition_`; the model receives canonical tool output and stable task/candidate identifiers.

- [ ] Write failing integration tests for upload/proxy limits, protected inference route, model finish/error/cancel mapping, attachment/session isolation and candidate tool API calls.
- [ ] Implement fixed-route inference through a real dsh model/Agent API. Preserve reconstructable model inputs and actual provider/model metadata. Follow installed public contracts; no provider credentials in frontend or candidate payload. When no model is ready, expose a clear configuration error and keep parsed tasks.
- [ ] Register conversation tools and a real, discoverable/loadable recognition SKILL through public plugin seams. Read attached files through the attachment service from exact owning session, not arbitrary host paths. Bind verified account context to the exact Agent session; revalidate before every business call. No model-supplied identity, token or cookie.
- [ ] Extend the existing protected same-origin ontology proxy to the recognition routes with bounded bodies/timeouts. Preserve its allowlist and existing auth/cookie filtering; add only the required routes. Bridge candidate links to the ontology review UI using safe task IDs.
- [ ] Add integration wiring so a normal platform start loads the tools and inference bridge. Do not modify the shared installed dsh packages or existing home/configuration. Record actually effective configuration and skill version on execution.
- [ ] Run integration tests/typecheck/build and verify one real configured model call if existing credentials permit; record unavailability honestly if external model access is absent. Commit scoped files and report the actual supported chain.

## Task 3: Upload, parse preview, candidate review and adoption UI

**Own files:** new `frontend/packages/workbench/src/features/ontology/recognition/` components/styles and HTTP service/tests; minimal `OntologyPage.tsx`, `client.tsx` and styles/service wiring. Do not replace existing manual creation or official composer.

**Interfaces:** Consume Task 1 shared contract and Task 2 same-origin proxy. Inject a `RecognitionService` into OntologyPage; errors never fall back to mock. Successful adoption supplies the server-read-back OntologySnapshot to the existing page.

- [ ] Write failing HTTP/service and review-state tests: invalid responses, retries retaining selections/edits, conflict refresh, cancellation and idempotent adoption; test against exact shared DTOs.
- [ ] Add “上传文档识别” alongside existing manual creation and a recoverable recognition-task list/review entry. Upload supported files with limits before encoding, display parsing progress/errors, sheet/header/range preview and source/accounting warnings. Reopen a task after reload using persisted API data.
- [ ] Add explicit “开始识别”, cancel/retry and task status handling. Display model-unavailable feedback without fake candidates. Model execution starts only from the requested action or the Agent tool path.
- [ ] Render editable candidate object/property fields, relationship/semantic suggestions, evidence, conflicts and questions. Allow item selection, reject invalid choices, retain unsaved edits on failures and require explicit adoption. Refresh the current model after 409 and retain review edits.
- [ ] Navigate from an Agent-returned safe task link to the same review UI. Adapt desktop/390px and both themes using existing tokens and modal/accessibility helpers. Keep one official composer and preserve unsaved manual forms.
- [ ] Run frontend tests/typecheck/build and browser tests for actual upload, preview, inference success/failure, review edits, adoption/readback, reload, mobile, themes and existing manual creation. Fixture inference is restricted to isolated acceptance; production uses Task 2 bridge.
- [ ] Commit scoped files and report test evidence and screenshots.

## Task 4: Whole-chain acceptance, review and integration

**Own files:** isolated acceptance scripts/evidence, CI configuration only as needed, delivery documentation and plan ledger.

- [ ] Verify clean baseline and each task's scoped review (spec and quality), repair material findings before proceeding. Record decisions and task commits in `.superpowers/sdd/2026-10-15-file-assisted-ontology-recognition/progress.md`.
- [ ] Run relevant domain, API/PostgreSQL, frontend, dsh plugin and build checks. Add recognition migration/tests to CI so ordinary CI verifies the new paths. Test a real file -> actual provider inference -> candidate -> reviewed adoption -> fresh readback with current model configuration, or state the exact external blocker without claiming live success.
- [ ] Run isolated real browser acceptance on owned free ports, preserving source services and all normal ontology/shared/Auth/Storage data. Cover both entrances and permission failure; separate fixture-based UI evidence from live model evidence.
- [ ] Obtain an independent whole-branch review; fix material issues and rerun only affected checks.
- [ ] Integrate through a safe branch/PR or normal merge without replacing concurrent WIP, in accordance with existing authorized production workflow. Verify exact-head CI and fixed-entry deployment/acceptance where possible; do not claim integration from source tests alone.
- [ ] Update the design's implementation status, write a delivery record with exact commit/runtime evidence and remaining external limitations, and open a reviewable artifact for the user.
