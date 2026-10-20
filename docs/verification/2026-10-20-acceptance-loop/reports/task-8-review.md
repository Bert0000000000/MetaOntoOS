# Task 8 / C2 review

## Spec Compliance

- ❌ Issues found. The requested C2 surface is implemented, but atomic full-target predicate validation is not protected against concurrent platform-state writes, and an unmatched execution decision can terminalize a valid confirmed proposal. Both are C2 correctness issues; see Important findings below.
- ⚠️ Cannot verify from this diff: C3 bounded proposal listing, frontend service/editor/confirmation UI, official native conversation, live GoTrue/browser acceptance, and full dedicated-database suites. These are explicitly assigned to C3 and are not C2 defects. No deployment or cloud acceptance is inferred.
- Scope reviewed: `b7f4c13c086b462fbbbf5490091a686466d0602a` → `8841e055ea9c0d2cc4fc6000e04cd44bc5485a8e`, against `task-8-brief.md` and the binding design. The initial diff tool response was truncated; missing ranges were recovered from that same supplied diff package. Changed source files were not separately reread and no Git command was run.

## Strengths

- `backend/src/application/repository.ts:139` and `:157`: proposal/confirmation persist application metadata only; actual business mutation is confined to the execute path at `:186`. The existing real API/database acceptance checks zero business rows before execution, exact 001/005 updates, unchanged canonical source values, reconstructed-service readback and immutable result audit.
- `backend/src/application/provider.ts:14` and `:25`: formal publication/version selection, typed registered provider, structured assignments and conservative single-action flow admission preserve the source-provider distinction and refuse executable prose/scripts/URLs.
- `backend/src/application/repository.ts:33`, `:36`, `:55` and `:192`: persisted Shared/session admission, current policy/group checks and elapsed-time rechecks are integrated into the same transaction. `backend/src/application/controller.ts:8`, `integrations/dsh-workbench/src/application-api-host.mjs:16` and `integrations/dsh-workbench/src/personal-runtime-broker.mjs:19` provide separate host/Agent ingress and exact route confinement.
- `backend/src/application/repository.ts:179`–`:202`: a same-connection savepoint correctly contains CAS, success receipt and result audit; known SQL failures roll back business writes before recording safe failure. `:205`–`:208` distinguishes ambiguous execution commit outcomes. `backend/migrations/0016_application.sql:28`–`:39` supplies FORCE RLS and append-only runtime audit/receipt privileges.
- `backend/src/data/asset-lock.ts:5` and `backend/src/data/repository.ts:127`: shared/exclusive advisory locking covers the first asset-settings insertion race without creating settings on reads. The deterministic existing acceptance case exercises the supported DataRepository path.

## Issues

### Critical (Must Fix)

- None found.

### Important (Should Fix)

1. **[P1] Serialize the complete predicate population against every accepted C1 writer.** `backend/src/application/repository.ts:183`–`:186` compares the full target set, then CASes only matching targets. Its transaction uses READ COMMITTED (`:46`), both workspace locks are shared (`:33`, `:38`), the asset lock is shared (`:40`), and the key/proposal locks are independent for different requests/proposals. The unchanged C1 primitive reads stored state without population locking at `backend/src/data/object-state.ts:54` and guards only supplied target revisions at `:133`–`:137`.

   Concrete nonserializable interleaving: the same object has row A with platform status `X` and row B with `Y`. Confirm proposal P (`status=X`, assign `Y`) targeting A, and proposal Q (`status=Y`, assign `X`) targeting B. Start both executions with different keys. Both complete their fresh full scan before either CAS, so each matches its frozen target set. P updates A and Q updates B; disjoint target CASes and receipts can both succeed. In either serial ordering, the first operation makes both rows match the second proposal, so the second must reject its now-stale full target set. The current implementation permits an outcome that neither legal ordering permits.

   Fix with a shared, enforced writer protocol covering `(workspace, object)` from **before the initial state read/full scan through commit**, or equivalent database serialization that detects this predicate dependency. The protocol must apply to every legal `ObjectStateSession.compareAndSet` caller, not just an ad hoc lock around this HTTP method or target-row updates. The current only production CAS call is `application/repository.ts:186`; the C1 internal trust boundary explicitly delegates transaction locks to callers (`data/object-state.ts:39`–`:41`). Encode/document and enforce the writer admission there so future trusted callers cannot bypass it. Preserve read-only scans, source locking order, and first-row insert coverage. Add a deterministic, serially run dedicated fixture test for the two-proposal interleaving; verify one stale failure and atomic audit/receipt/state.

2. **[P1] Reject a mismatched decision before allowing durable execution failure to change the proposal.** `backend/src/application/repository.ts:181` checks digest/revision inside the savepoint whose catch at `:195`–`:202` converts every DomainError into a terminal failed proposal. Thus a same-confirming-account request using a fresh key but the wrong digest or revision destroys the legitimate confirmed proposal, even though it never matched the confirmed decision. `:200` additionally assigns the durable revision from untrusted `request.revision + 1`, allowing arbitrary revision jumps or regression. The separate rejected-execution recorder correctly requires exact digest/revision (`:115`); the normal savepoint failure path lacks that condition.

   Focused no-I/O reproduction executed the real `ApplicationRepository.execute` control flow with in-memory admission/transaction/persistence stubs: existing proposal `confirmed`, revision 1, digest `a…`; request digest `b…`, revision 999, fresh key. Result was **failed, revision 1000, APPLICATION_PROPOSAL_STALE**, rather than refusal preserving the confirmed proposal. No SQL, fixture, source, or product-file mutation was involved.

   Validate the exact digest/current revision along with confirmed state and confirming account before entering the durable attempt/failure conversion boundary. Only a matched execution attempt may terminalize that proposal, and derive its next revision from persisted state. Keep expiry/authorization/CAS failures of a valid attempt durable. Add wrong-digest and stale/future-revision fresh-key tests asserting unchanged proposal lifecycle/revision and zero business writes.

### Minor (Nice to Have)

- No new minor finding. Existing SVG title and localStorage warnings in `backend/.local/task8-workbench.log:186` and `:701` remain the already assigned Task 9 follow-up; they are not duplicated as a C2 blocker.

## Focused Checks and Evidence

- Cross-cutting risk: C1 scan/CAS concurrency and writer authority. Read the unchanged `backend/src/data/object-state.ts`; searched production `openObjectStateSession`/`compareAndSet` callers. The ontology repository uses the session for reads; the only production CAS call is C2 at `application/repository.ts:186`. This establishes the population-lock gap above, not a new public-write endpoint.
- Cross-cutting risk: stale persisted account/session evidence and lock waits. Read unchanged `backend/src/identity/current-session.ts:15`–`:29`: session binding is locked, current human/account binding is checked, and the returned closure rechecks elapsed expiry. C2 calls that closure after waits and before returning from its transaction. No separate new defect found there.
- Cross-cutting risk: source/config mutation serialization. Checked the supplied DataRepository save hunk, new asset lock, and targeted transaction/writer references. Existing first-disable insertion evidence is present; it does not cover concurrent object-state predicate changes.
- Existing logs inspected, not rerun: `backend/.local/task8-backend.log:111` reports 103/103; `backend/.local/task8-final.log:16` and `backend/.local/task8-capability-green.log:16` report 14/14; `.local/task8-integration.log:102` reports 97 passed / 1 existing Windows skip; `backend/.local/task8-workbench.log:885` reports 362/362. These passing runs do not exercise either newly identified case.
- Ran only the focused no-side-effect in-memory execute reproduction described in Important 2, via `node --import tsx --input-type=module -`; exit 0 with the observed failed/revision-1000 result. No suite reruns, database writes, migrations, Git/index/HEAD changes, or subagent dispatch occurred. This report is the only file written by the review.

## Assessment

**Task quality: Needs fixes.**

The implementation substantially satisfies C2 and provides useful real API/database evidence, but full-set write skew and invalid-decision terminalization undermine the execution boundary. Fix those two cases and add focused regression evidence before approving the C2 gate.
