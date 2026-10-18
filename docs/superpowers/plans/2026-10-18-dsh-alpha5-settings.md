# dsh alpha.5 authenticated settings Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Restore authenticated public-Web native settings using the official fix and prepare a verified runtime upgrade.

**Architecture:** Pin the existing official dependency to alpha.5. Keep the current account-bound gateway and controlled pre-built-image updater. Obtain live cloud acceptance separately from local source and fixture evidence.

**Tech Stack:** Node 24, official DeepSeek Harness, Cordis, React, Docker, Tencent Lighthouse.

**Spec:** `docs/development/2026-10-18-dsh-alpha5-repair-contract.md`.

## Global Constraints

- Target official dsh version: `0.2.1-alpha.5`, exact pin and regenerated lockfile.
- Do not edit published dsh files or spoof `remote.$host.isLoopback`.
- Preserve same-origin checks, account binding, namespace restrictions, revision conflicts and write-only credentials.
- Preserve non-root containers, read-only root filesystems, account volumes, keys, passwords and published flags.
- Do not add arbitrary package installation or Docker operations to public APIs.
- Work only in this managed worktree; the original checkout and its installed dependencies are read-only references.
- No remote deployment, main push, real credential input or production settings writes by the code implementer.

### Task 1: Official upgrade, regression proof and version integrity

**Files:**
- Create: `integrations/dsh-workbench/test/authenticated-settings-client.test.mjs`.
- Modify: `integrations/dsh-workbench/package.json`, `package-lock.json`.
- Modify live version guards/receipts as needed: `scripts/start.mjs`, `scripts/build-layout.mjs`, `scripts/smoke-personal-runtime.mjs`, `src/host.mjs`, `src/layout-host.mjs`, `src/personal-runtime-server.mjs`, `personal-runtime/host.mjs` (all under the integration).
- Modify the canonical root `scripts/development.mjs` version comparison and covering fixture only as needed to keep its exact locked-version rejection consistent with the new pin; do not run lifecycle operations.
- Adapt live test-only plugin imports in `personal-runtime-host-runtime.test.mjs`, `employee-team-seam.test.mjs`, `recognition-host-runtime.test.mjs`, and `dsh-feature-policy.test.mjs` if the genuine new module namespace replaces its old default export; preserve assertions and real producers.
- Extend the owned `smoke-personal-runtime.mjs` acceptance with authenticated HTML/local asset reads so a production image's client injection graph is exercised without test SDK dependencies.
- Update: integration README for the new official baseline and controlled image preparation.
- Add a small first-party version helper with tests only if it removes repeated live version literals; include it in image curation and reproducibility fixtures if the personal image imports it.
- Historical verification reports and semver unit-test examples stay unchanged.

**Interfaces:**
- Consumes official public client exports `apply`/`inject`, `configForms.describe().ensure()/getSnapshot()`, and namespace form `getSnapshot()/set()/mutate()`.
- Produces an exact pinned installed graph, accurate live version receipts, and a regression test that runs the actual shipped browser bundle with a non-loopback Remote fact.
- A test-only settings-client fixture returns `{forms, close}`; its Remote transport may be controlled, but schema/settings persistence and the client mirror must be real. Prefer real Cordis/ConfigEditor/Settings in a disposable profile, as existing image tests do.

- [ ] **Step 1: Add the failing regression and run it against alpha.2.**

Use a private fixture profile and the real published browser factory, not source-text assertions. Its host fact is false; never overwrite it. The assertions must cover:

```js
await client.forms.describe().ensure();
assert.ok(client.forms.describe().getSnapshot().view);
const form = client.forms.get('ui-settings');
assert.equal(form.getSnapshot().writable, true);
assert.equal(await form.set('enabled', false), true);
await client.close();
const reopened = await openClient();
await reopened.forms.describe().ensure();
assert.equal(reopened.forms.get('ui-settings').getSnapshot().value.enabled, false);
```

Implement `openClient(): Promise<{forms, close}>` only in the test. The provider profile, schema and saved document are owned by the test. It must also verify `isLoopback` remains false and a read-only or refused Host write does not become accepted. The original checkout's `.local` dependency graph can be selected via a test-only environment path for RED; do not junction that graph into a writable npm prefix.

Run: `node --test integrations/dsh-workbench/test/authenticated-settings-client.test.mjs`.
Expected before upgrade: the writable Host view is missing on non-loopback.

- [ ] **Step 2: Upgrade the exact official pin and regenerate the lock.**

```json
"@deepseek-ai/dsh": "0.2.1-alpha.5"
```

Run npm's lock generation with the official registry, then install only into this worktree's integration and its `.local` runtime. Reuse unchanged frontend/backend dependencies read-only if needed. Do not run npm through a junction pointing at the original dependency tree.

- [ ] **Step 3: Align live guards and receipts with the exact pinned/installed version.**

The installed-versus-locked guard must still reject a mismatch; do not remove it. Derive live receipts from the installed official manifest or the validated exact pin rather than leaving alpha.2 literals. Keep `buildPersonalRuntime` curation/EOL/permissions contracts intact. Source changes stay minimal: no settings adapter is needed for the official alpha.5 fix.

- [ ] **Step 4: Verify and self-review.**

```powershell
node --test integrations/dsh-workbench/test/authenticated-settings-client.test.mjs
node --test --test-reporter=tap scripts/tests/*.test.mjs frontend/tests/*.test.mjs frontend/packages/workbench/tests/*.test.mjs integrations/dsh-workbench/test/*.test.mjs docs/prototypes/tests/*.test.cjs
npm run typecheck --prefix integrations/dsh-workbench
npm run build --prefix integrations/dsh-workbench
npm run build:platform --prefix integrations/dsh-workbench
node frontend/tests/entry-routing.browser.mjs
```

Record RED/GREEN, exact version, command exit codes/counts, legitimate platform-specific skips, and compatibility concerns. Do not weaken assertions or add skips to turn new-version failures green. Report upstream breaks before expanding production changes.

- [ ] **Step 5: Commit the implementation on `codex/dsh-alpha5-settings` and report.**

```powershell
git diff --check
git add <explicit task files>
git commit -m "fix(dsh): upgrade authenticated web settings to alpha.5"
```

The controller reviews the task and whole branch, merges the verified commit to main under the existing user authorization, prepares the exact cloud image/version tag and backups, and executes the Spec's live acceptance. Only then is the user-facing repair complete.
