# MetaPlatform-Ontology Repository Migration Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Initialize the empty MetaPlatform-Ontology repository and migrate the approved MetaPlatform architecture, product, delivery and Agent-governance baseline without inheriting legacy code or database history.

**Architecture:** Preserve the approved document paths so cross-references remain stable, but perform an explicit greenfield normalization pass. A manifest and deterministic validator make the migrated corpus auditable; the new repository starts from canonical migration `0001` and has no runtime dependency on the source repository.

**Tech Stack:** Git, Markdown, PowerShell 7, Python 3.12 standard library, SHA-256.

**Spec:** `docs/superpowers/specs/2026-09-01-metaplatform-ontology-greenfield-repository-design.md`

## Global Constraints

- Source repository: `D:\Hermes\Workspace\10_Projects\2026-07-02-MetaPlatform` at commit `58650fdb`.
- Target repository: `D:\Hermes\Workspace\10_Projects\MetaPlatform-Ontology`, branch `main`.
- Migrate exactly nineteen approved source documents; do not copy source code, `.git`, secrets, caches, databases or temporary paths.
- `AGENTS.md` is the single Agent rule authority; compatibility files contain pointers only.
- New schema history starts at `0001_platform_foundation` and follows the PI-ordered chain in the design spec.
- The migration must leave no effective reference to the excluded legacy MVP roadmap or legacy Alembic chain.

---

### Task 1: Establish repository governance and navigation

**Files:**
- Create: `AGENTS.md`
- Create: `agent.md`
- Create: `CLAUDE.md`
- Create: `README.md`
- Create: `docs/README.md`
- Create: `.gitignore`

**Interfaces:**
- Produces: one Agent authority and stable documentation entrypoints.
- Consumes: approved greenfield repository design.

- [x] **Step 1:** Write root governance files with the approved architecture, safety, evidence and completion rules.
- [x] **Step 2:** Make compatibility files point to `AGENTS.md` without duplicating its rules.
- [x] **Step 3:** Add root and documentation indexes that declare the authority order.
- [x] **Step 4:** Verify every pointer resolves inside the target repository.
- [x] **Step 5:** Stage governance files for the repository baseline commit.

### Task 2: Import the canonical nineteen-document corpus

**Files:**
- Create: three approved files under `docs/superpowers/specs/`
- Create: one approved file under `docs/adr/`
- Create: fifteen approved files under `docs/superpowers/plans/`

**Interfaces:**
- Produces: an immutable source snapshot identified by source path, commit and SHA-256.
- Consumes: only files listed in the migration manifest allowlist.

- [x] **Step 1:** Copy only the allowlisted files while preserving relative paths.
- [x] **Step 2:** Assert that the excluded legacy roadmap and all source runtime directories are absent.
- [x] **Step 3:** Record the pre-normalization source SHA-256 for each imported file.
- [x] **Step 4:** Compare the imported file count with the allowlist count of nineteen.
- [x] **Step 5:** Stage the imported corpus after normalization succeeds.

### Task 3: Normalize the corpus for a `0001` greenfield implementation

**Files:**
- Modify: imported specifications, plans and ADR where legacy references occur
- Create: `docs/migration/2026-09-01-source-manifest.md`

**Interfaces:**
- Produces: the canonical revision chain `0001_platform_foundation` through `0014_deployment_operations_v1`.
- Consumes: source snapshot hashes and the approved revision ownership table.

- [x] **Step 1:** Replace the excluded roadmap reference with `2026-09-01-metaplatform-agile-program-delivery.md`.
- [x] **Step 2:** Remove old repository absolute paths and reclassify source-state observations as migration history or planned work.
- [x] **Step 3:** Rewrite every Alembic file/revision/down-revision reference to the PI-ordered greenfield chain, splitting combined legacy ownership where required.
- [x] **Step 4:** Remove legacy-IAM retirement as a schema predecessor; require Supabase Auth and Keycloak broker from `0001` onward.
- [x] **Step 5:** Record every copied, excluded and semantically rewritten item in the source manifest.

### Task 4: Add deterministic repository-document validation

**Files:**
- Create: `scripts/verify-repository-baseline.ps1`
- Create: `acceptance/repository-baseline.json`

**Interfaces:**
- Produces: exit code `0` plus a JSON baseline report when all constraints pass; nonzero plus stable error codes otherwise.
- Consumes: target document corpus, migration manifest and Git index.

- [x] **Step 1:** Validate required file counts, authority pointers and internal Markdown references.
- [x] **Step 2:** Validate 15 modules, 21 Sprints, 4 MVPs, 8 engineering plans, Markdown/HTML/PDF/DOCX, four canonical hosts and two topologies.
- [x] **Step 3:** Reject source absolute paths, excluded roadmap dependencies, legacy revision IDs, legacy identity authority, unresolved TODO/TBD/FIXME markers and duplicated Agent rules.
- [x] **Step 4:** Validate the greenfield migration chain has one head, unique IDs and PI-ordered ownership.
- [x] **Step 5:** Run the validator and write `acceptance/repository-baseline.json` only from current target files.

### Task 5: Verify and commit the new repository baseline

**Files:**
- Verify: every file created or normalized by Tasks 1–4

**Interfaces:**
- Produces: one clean, reviewed Git baseline commit ready to integrate into `main`.
- Consumes: successful repository validator output and staged diff.

- [x] **Step 1:** Run `pwsh -File scripts/verify-repository-baseline.ps1` and require `REPOSITORY_BASELINE_PASS`.
- [x] **Step 2:** Run `git diff --cached --check` and reject whitespace errors.
- [x] **Step 3:** Inspect the staged allowlist and prove no source code, secret, cache or temporary file is present.
- [x] **Step 4:** Commit with `chore(project): initialize MetaPlatform Ontology baseline`.
- [x] **Step 5:** Confirm `git status --short` is empty and report the commit ID and project-session entry documents.

## Self-Review

- The plan covers repository governance, exact document import, greenfield semantic normalization, deterministic validation and one auditable commit.
- The source and target boundaries are explicit, and the new repository has no runtime dependency on the source checkout.
- The revision chain starts at `0001`, follows PI order and does not retain legacy IAM contraction.
- No step creates product code or claims that MetaPlatform functionality is implemented or production-ready.
