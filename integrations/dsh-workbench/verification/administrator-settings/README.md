# Administrator settings acceptance

Historical evidence: this directory records the superseded administrator-only settings behavior. Current two-owner original-native-settings and AI catalog evidence is in `../native-settings/`; the adapted runner retains its existing filename `backend/scripts/verify-dsh-administrator.ts`. Do not treat the role-driven runtime recreation or member-denial statements below as the current product contract.

Run from `backend` with the existing dedicated worktree runtime and migration-admin configurations:

```powershell
$env:NODE_ENV='test'
$env:METAONTOOS_TEST_DATABASE_NAME='metaontoos_personal_ai_928cde4c85'
$env:METAONTOOS_ACCEPTANCE_MUTATIONS='true'
node --import tsx scripts/verify-dsh-administrator.ts
```

This runner starts real Nest/PostgreSQL, the production account gateway/pool, the immutable image in `.local/personal-runtime-image.json`, and the unchanged official dsh browser. It uses its own UUID workspace, random in-memory fixture credentials, ephemeral public port, and `.local/administrator-acceptance-*` runtime root. It refuses canonical `postgres` and ports 3103/3104. Existing native browser/stream and profile-projection helpers are reused.

The runner uses the actual production 2500 ms admission recheck cadence, with no override. Immediate administrative denial, the 15-second old-socket revocation deadline, all existing auth timeouts and no-write-retry gates remain unchanged. Diagnostic runs with an artificial 300 ms cadence exposed backend auth header timeouts during native credential bursts and database WAL/advisory/workspace queueing. Production-cadence acceptance does not establish capacity under that accelerated polling workload.

The final observed run used `node --import ../.local/admin-fetch-diagnostics.mjs --import tsx scripts/verify-dsh-administrator.ts`; that ignored local preload records passive transport/event-loop timing. A hook passed to the tsx CLI parent is not inherited by its child, so use the direct loader form when observing diagnostics. The final source/runner/image fingerprints are recorded in `report.json` and the Task 3 report.

`report.json` records source/image/runner fingerprints, real gates, safe DOM metadata, and exact cleanup outcomes. Screenshots show official Agent cards and the plugin form after all key editors are closed. Private configuration, cookies, keys, passwords and connection strings must not appear in evidence. Fixture owner/model names are intentionally public test data. Ignored runtime diagnostics remain local.

The runner verifies administrator/member session capability, official YAML viewing/default controls, plugin save/readback, published policy application across the enabled preset profile, cold persistence, same-cookie demotion/socket revocation, safe member recreation with the same volumes, role restoration, forged-role/foreign-account denials, write-only credentials and account catalog/chat isolation. It never sends a model request or installs a package. Creator admission and pinned pnpm availability do not prove Creator generation, package installation, or an external provider. Ordinary actual model/attachment consumer evidence lives in the separate personal-runtime acceptance suite.

Cleanup uses only the exact run workspace and own Docker labels; volumes are removed only after checking ownership and that no container references them. No global prune, canonical service restart, legacy shared HOME mutation, or unrelated workspace deletion is performed.
