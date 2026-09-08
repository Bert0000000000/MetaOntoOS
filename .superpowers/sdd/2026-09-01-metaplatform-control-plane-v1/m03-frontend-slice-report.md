# M03 frontend lifecycle-collection slice

Date: 2026-09-08. Commits: `bef73c5` (`feat(frontend): expose m03 lifecycle collections`), `3ed0600` (`test(frontend): cover m03 collection switching`), `1160aea` (`fix(frontend): preserve m03 refresh failures`), `633fcd9` (`fix(frontend): fence stale m03 collection responses`), `93666c8` (`fix(frontend): fence lifecycle workspace refreshes`), `b8084fc` (`fix(frontend): fence m03 lifecycle responses`), `56c28c2` (`fix(frontend): bind m03 collection refresh generation`), `ab4fa49` (`fix(frontend): fence stale m03 mutation failures`), `b1865b4` (`fix(frontend): fence concurrent and unmounted requests`), `58fa6a7` (`fix(frontend): fence m03 unmounted requests`).
Status: bounded UI slice verified; this report does not claim Feature Done,
Sprint completion, deployment acceptance, or Gate/GA completion.

## Delivered boundary

`M03Workspace` now exposes the eleven registered M03 lifecycle collections in
the workbench selector:

`artifacttypeschema`, `artifactenvelope`, `evidencebundle`, `reportartifact`,
`actionplan`, `approvalrequest`, `approvalrecord`, `decisionrecord`,
`executionreceipt`, `artifactrepresentation`, and `retentionlegalhold`.

The slice adds focused UI contract tests for the complete collection list,
collection switching, post-write refresh failure preservation, and stale
collection/root-response fencing. The shared `LifecycleWorkspace` and the
specialized `M03Workspace` now reject stale probe/mutation/response-body
responses before they can overwrite the active rendering state; M03 collection
and mutation refreshes are also bound to the root probe generation, including
non-2xx and network-error paths. M03 mutations additionally have their own
sequence token, and both shared and specialized workspaces invalidate
in-flight work on unmount. It
does not add a backend owner, persistence, authorization provider, or a
business E2E path. The existing fail-closed behavior remains authoritative:
without all three M03 subject values (tenant, human subject, employee subject),
the API probe reports missing context and mutation/refresh controls remain
disabled; no successful state is fabricated.

## Verification evidence

Executed from the repository root:

```text
npm test --prefix metaplatform-frontend
7 test files passed; 79 tests passed; 0 failed
npm run typecheck --prefix metaplatform-frontend
passed
npm run build --prefix metaplatform-frontend
passed (Vite 6.4.3; 42 modules transformed)
```

The local Vite preview for this repository responded `HTTP 200` on
`http://127.0.0.1:9210/m03` on 2026-09-08. This preview is a review surface only;
it is not target-environment or production evidence. Port `9200` is an older
workspace and is not evidence for this repository.

## Remaining boundary

The eleven collection options and UI race guards do not prove that their REST lifecycle
interfaces, Artifact owner, Approval/Evidence/Receipt producers, dual-subject
authorization, storage provider, recovery/rollback, or business E2E are
implemented. Sprint 1.3 remains `BLOCKED` / `GOAL-SPRINT-1.3 INVALIDATED` until
those required evidence classes are current.
