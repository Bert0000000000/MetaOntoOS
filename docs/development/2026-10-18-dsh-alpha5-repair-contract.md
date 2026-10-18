# Authenticated Web settings and dsh alpha.5 repair

## User requirement

The deployed personal workbench must load its provider directory and persist
the owning account's native settings. The reported error is
`加载提供商目录失败: settings are unavailable in this browser`.
The version panel must accurately report the running version and a prepared
official runtime image must be usable by the existing controlled updater.

## Confirmed evidence

- Baseline: `c61988e55c12ecb764693c85c1b0170b5c300efe`, official dsh
  `0.2.1-alpha.2`, HTTPS public entry, one container per account.
- The installed official `ui-settings` client selects memory-only persistence
  when `remote.$host.isLoopback` is false. Models therefore receives no settings
  mirror and reports the exact user error before configuration can be edited.
- Official npm currently publishes `0.2.1-alpha.5` on the same alpha channel.
  Its published settings client removes this loopback-only selection and uses
  the authenticated Host settings mirror. The official package was inspected,
  not modified.
- The cloud version panel reports `metaontoos-personal-dsh:0.2.1-alpha.5`
  is not built. The existing updater only applies pre-built local images.

## Repair boundary

Upgrade the pinned official dependency to `0.2.1-alpha.5` and validate its
compatibility with the existing adapter, rather than altering the published
official browser code or spoofing loopback. Keep origin checks, account binding,
namespace restrictions, write-only credential handling, revision conflicts,
non-root containers, read-only root filesystems and persistent account volumes.
Do not add arbitrary package installation or Docker operations to public APIs.
Do not change the user's keys, passwords, selected model or published flags.

## Acceptance

1. A real official settings client with `isLoopback: false` loads a redacted,
   writable Host view and persists a harmless preference through its form API.
   A fresh client reads the accepted value. The old dependency must fail first.
2. Source tests, typechecks, builds and relevant owned browser regressions pass
   against the upgraded dependency. No skips added to conceal incompatibility.
3. Running, locked and image versions agree; historical fixtures remain history.
4. Before cloud activation, verify the candidate's official package version,
   non-root imports, exact source manifest and image identity. Publish its
   immutable image also under the canonical version tag used by the updater.
5. Back up the database and relevant account volumes on the server, retain the
   previous release/image, then use the standard release with rollback checks.
6. Live HTTPS acceptance: provider directory loads; a non-secret native setting
   saves and reads back after reload, preferably the normal preview-welcome
   acknowledgement rather than changing an arbitrary user preference; version
   check reads alpha.5; current-image updater status is coherent. Synthetic model
   configuration persistence is verified only in the owned disposable smoke.
   Do not enter real credentials or change the user's selected model.

Official reference:
https://github.com/deepseek-ai/deepseek-harness/blob/master/packages/client/ui-settings/README.zh.md
