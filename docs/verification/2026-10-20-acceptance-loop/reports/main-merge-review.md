# Main merge integration review

Reviewed source: `acd5da118f02ec8c1e7e9cf4dd1d129b267ddefa`.
Parents: `4932b3cccd8941954e385186729b73798bfcbe9f` and `0ec1c6bdbc47004f3af19fc8c667958ec772928d`.

This is the requested merge-resolution gate. I read `main-merge-resolution.diff` first and reviewed its 12 paths, plus the unchanged interfaces needed to assess those resolutions. The prior A1–C3 implementation review was not repeated. The inspected source paths match the merge commit; no source, index, HEAD, branch, runtime configuration, service, or database was changed during this review. No suites were rerun. This report is the only file written.

## Strengths

- The backend retains both parents' capabilities and their security boundaries: parsed-file registration, HTTP integration, and account-authenticated application routes remain registered together.
- The native DATA entry now composes both workflows explicitly. Its real combined-page regression traverses the rendered `DataCenterPage` element tree to verify the inner `DataPage` receives recognition, ontology, and the account recovery key. The account-switch regression checks service replacement and rejection of a late old-account result.
- Migration and test-list conflict resolution is additive and exact. Both full migration inventories contain all 19 repository migration filenames once; both contested backend test commands equal the union of their parents without duplicate entries.

## Requirements and bridge checks

| Requirement | Result and code evidence |
| --- | --- |
| Retain integration and parsed-file registration | PASS — `backend/src/app.ts:68`–`72` constructs application, data, registration, and integration services. `backend/src/data/controller.ts:7` accepts `(service, registrations, onSaved)`; its registration route remains at line 10. |
| Preserve disable → runtime cancellation | PASS — `backend/src/data/controller.ts:20` invokes the third callback after the successful save. `backend/src/app.ts:71` cancels the integration dataset when the returned asset is disabled. The unchanged runtime cancellation interface is `backend/src/data/integration-service.ts:20`. |
| Register all three controllers, preserve finite request limits and close paths | PASS — `backend/src/app.ts:192` registers application, data, and integration controllers together. Lines 193–198 retain finite default, object-query, recognition, personal-AI, model-call, integration import/configuration, and application limits. Line 238 closes both runtimes and includes application and integration repositories with existing repositories. |
| Preserve authentication and identity authority | PASS — `backend/src/app.ts:203`–`217` retains the host bearer check, caller-identity-header rejection for both data controllers, account-service requirement for application, same-origin writes, and verified-session resolution. `backend/src/application/controller.ts:7`–`23` retains verified identity, trusted ingress, exact paths, and capability/proposal/confirmation/execution routes. Registration receives the actor-bound ontology repository at `backend/src/app.ts:71`; its existing transaction remains server scoped at `backend/src/data/registration.ts:31`–`40`. |
| Preserve proxy whitelist, import size, strict registration, and other limits | PASS — `integrations/dsh-workbench/src/data-api-host.mjs:5` keeps 24 MiB imports and 16 KiB other writes. Lines 11–40 retain the integration whitelist and exact registration route; lines 75–78 retain the exact registration envelope. The merged dispatch at line 115 chooses registration validation, asset validation, or integration-envelope validation without relaxing any branch. Same-origin, caller-header, cookie, host-token, bounded-response, and disconnect handling remain at lines 87–132. |
| Preserve native DATA, APP, account generation, and file registration | PASS — `integrations/dsh-workbench/src/client.tsx:147`–`171` retains all services under the generation-bound fetch and rebuilds them on account changes. Lines 255–259 mount keyed `DataCenterPage`, forward current recognition/ontology/recovery context, and retain APP. `frontend/packages/workbench/src/features/data/DataCenterPage.tsx:19`–`30` forwards those values to its inner `DataPage` while retaining dataset/source navigation. `DataPage.tsx:22` and `:88`–`89` retain the integration props and upload/registration entry together. |
| Assess the actual combined-page/account-switch regression | PASS — `integrations/dsh-workbench/test/data-center-client.test.mjs:55`–`80` exercises the actual native `apply` wiring and real service factories. It checks inner-page prop forwarding and distinct service/recovery values after account change, and rejects the held old-account integration result. The new `useContext` fixture at line 42 supplies the existing UI context needed to invoke `DataCenterPage`; it changes no product behavior. The common stale-response guard remains at `integrations/dsh-workbench/src/framework/auth-client.ts:22`–`28`. |
| Preserve migration filenames and existing integration migration | PASS — `backend/scripts/configure-ci.mjs:13`–`31` and `infra/tencent/migrate.mjs:10` each contain all 19 SQL filenames exactly once, including both distinct `0015` names and `0016_application.sql`. `backend/scripts/migrate-data.mjs:9` retains the four required data/object/application migrations. `0015_data_integration.sql` has the same Git blob in first parent and merge: `d1580fec6641699fa712c98da587fcb6f5718edf`. Cloud migration receipts remain keyed by full filename and verify existing checksums at `infra/tencent/migrate.mjs:22`–`30`. |
| Preserve backend test commands | PASS — static comparison of `backend/package.json:11`–`12` against both parents found no missing, extra, or duplicated test-file tokens: 34 entries for `test`, 18 for `test:db`. |
| Preserve main's CSS fixes | PASS — compared with `4932b3cc`, `frontend/packages/workbench/src/features/data/data.css` has only 10 added registration styles; no existing lines were removed or changed. The CSS fixes from `8692180`/`4932b3cc` therefore remain. |

## Saved verification evidence

These are existing results inspected during this review, not new runs.

| Evidence | Result |
| --- | --- |
| Primary `.local/acceptance-main-merge-source-green.log:898`–`899`, `:1323`–`1329` | Both native DATA regressions pass; source total 1,294, pass 1,293, fail 0, skipped 1. |
| `main-merge-backend-test.log:308`–`314` | 294/294 pass; zero failures or skips. |
| `main-merge-backend-db.log:179`–`185` | 151/151 pass; zero failures or skips. |
| `main-merge-tencent.log:35`, `:40`–`42` | Migration-inventory test passes; 37 total, 27 pass, 10 existing platform skips. |
| `main-merge-build.log:2`–`5` | Platform client build succeeds. Independent read-only SHA-256 of `integrations/dsh-workbench/.local/main-merge-acd5da11/plugin/client.js` matches `f8ee0a34396bbfc8cd54cd7e0d9e18087188ef28b272bb804864cb6e605b4171`. This artifact was built only and was never served. |
| Backend, frontend, and integration typechecks | Coordinator-observed console results: all exit 0 on the merged product TypeScript sources. No raw logs were retained. The later change was confined to the mocked React context in the `.mjs` regression fixture. These results were not independently rerun. |
| `main-merge-resource-check.json` | Saved independent metadata receipt confirms the owned database is absent, original config bytes and realpaths restored, application role restricted, and original protected connection working. I performed no database queries or resource operations. |

The initial combined-entry fixture failure caused by missing mocked `useContext` is superseded by the fixed fixture and the saved full green source run. It is not evidence of a product regression.

## Issues

### Critical

None.

### Important

None.

### Minor

None in the merge-resolution scope.

## Recommendations and scope limits

Preserve the four uncommitted documentation edits in the primary checkout when completing the authorized Git publication. They are outside this merge-resolution review. The prior four ignored runtime directories and plan scratch retain their already-recorded automatic-approval policy limitation; no deletion was retried.

This source integration gate does not claim CI execution on a remote runner, activation of the new build, Tencent deployment, or fresh live acceptance. The existing service generations and historical served artifact were not modified by this review.

## Assessment

**Specification alignment: PASS. Code quality within the merge-resolution scope: PASS.**

**Safe to PUSH main: Yes, for the reviewed merged source `acd5da118f02ec8c1e7e9cf4dd1d129b267ddefa`, preserving concurrent documentation work.**

The resolutions retain both parents' required behavior and authority boundaries, and the saved merged-source checks support the combined interfaces. No actionable merge-introduced defect was found.
