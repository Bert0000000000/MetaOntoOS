# Task 4 report

Status: DONE for the corrected implementation scope. Controller review and final immutable-image/browser acceptance remain pending after Task 5.

Implementation commit: `4b7173e4eae2ddee0448d4af63927f52cc2a7cf6` on `codex/dsh-personal-ai-config`, based on `cb9f43733d6072a0c4c4c7963d71f2d9c93d9b45`.

## Changes

- Removed integration-owned Settings launcher/header/action/general-row/models-footer contributions, the browser administration-presentation flag, and unused personal Settings CSS. Original official Settings UI owns the page and menu. Platform navigation, account UI and theme integration remain.
- Server-verified active accounts receive their own complete native management environment regardless of platform `dshAdmin`. Retained private `owner.administration=true` is an internal account-self-management contract; it is not caller-selected or platform authority. Official Agent/Creator/plugin profile composition stays original. Removed role-dependent preset suppression and forced Standard defaults; native saved custom/Creator defaults survive cold profile reads.
- Removed role-based bootstrap reloads. Account mismatch, logout, expired identity, request equality checks, browser storage namespacing and private credential boundaries remain. Business routes still use their existing live backend authorization and body/response limits.
- Last-grant suspension/revocation immediately retires the private activation capability, rotates a fresh capability, and stops the previous runtime. New admission waits for prior shutdown. Private requests retain their original capability across upload, verification and buffered response boundaries; stale failures cannot remove replacement grants.
- Gateway revocation now closes only channels matching the retired activation capability. A stale channel cannot terminate the replacement activation's channel even when both use the same account/cookie. Native delivery and periodic recheck both cover this boundary.

## Compatibility decision confirmed by controller

The pinned installed `dsh-client-shortcuts` service/types do not expose `ctx.shortcuts.invoke`. Only the private registry has `invoke`; the public service has no forwarding method. Controller explicitly directed no speculative public call, private registry access, synthetic keyboard/DOM action, or replacement launcher.

Accordingly, `/website/ai-settings` and its trailing-slash form redirect to `/`, and the custom `#personal-settings` auto-opener was removed. Old direct bookmarks require clicking the original native Settings menu. Task 5 owns updated frontend explanation. No installed official package was edited.

## Verification

- RED: focused lifetime tests reproduced capability reuse after suspend/revoke, stale request/response admission, ordinary-account denial, role-driven bootstrap presentation, and stale native-event delivery. Original preset tests reproduced suppressed ordinary-account Creator/custom defaults. Source and real local HTTP redirect tests failed against the former launcher/hash implementation.
- GREEN: focused changed suites passed 51/51 before the final channel regression. The additional same-account replacement-channel test then reproduced overbroad channel retirement; both native-delivery and periodic-recheck variants pass after scoping retirement to the old capability.
- Final focused gateway command: `node --test integrations/dsh-workbench/test/personal-runtime-gateway.test.mjs` — 13/13 pass, exit 0.
- Final covering integration command: `npm test --prefix integrations/dsh-workbench` — 230/230 pass, 0 skipped, exit 0. The package check was repeated only after the newly found channel-retirement concern changed the gateway.
- `npm run typecheck` in `integrations/dsh-workbench` — exit 0. No client/type changes followed that check.
- Scoped `git diff --check` — exit 0.

Tests use real local HTTP/WebSocket servers and official installed profile/config-editor modules where relevant. The pool tests use the existing fake container-command boundary; no Docker daemon or external provider was used. No writes were retried.

## Limits and preserved state

This is source/unit/local-transport verification, not final 3103 or commercial-provider/Creator installation acceptance. No canonical restart, live Docker fixture, browser fixture, external model call or AI-center change was made. The original local-document action is no longer hidden by integration UI; its privileged RPC remains denied by the existing native method policy. Actual container desktop-open behavior was not exercised, and no host/file endpoint was added to make it appear successful.

Kept credentials/resolve private, explicit native method/path/size validation, account-fixed volumes, sandbox/host/platform controls and live business authorization. Preserved existing root delivery docs, `.local` diagnostics/failure evidence, personal-runtime report/screens and all unrelated WIP. The controller's concurrent spec compatibility clarification was left unstaged. No backend/frontend unchanged broad suites were run.

Concerns: final original-layout/menu/settings/ordinary-account acceptance and real two-account persistence remain controller-owned after Task 5. Context/block status: no remaining implementation blocker; the unavailable public Settings-open SDK method is handled by the controller-approved root redirect described above.
