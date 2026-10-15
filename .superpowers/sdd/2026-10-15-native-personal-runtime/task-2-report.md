# Task 2 implementation and verification

Task 2 source is implemented and the Linux image passes the controlled native runtime smoke. This is the container/adapter foundation; it is not Task 3 gateway authorization or Task 4 delivered browser/model-call acceptance.

## Scope and contracts

- `src/personal-runtime-pool.mjs`: verified caller supplies `{workspaceId,accountId,capability}`. The pool hashes the owner and runtime namespace, serializes ensure/stop, holds a per-owner process lock across managers, validates exact ownership labels before touching Docker resources, and rotates only that owner's activation when the capability changes. Persistent home/work volumes survive stop. Each activation has a separate labelled bridge network, removed after stop. Startup failures never return another instance. Public methods replace Docker failures with generic errors.
- Docker launch uses a read-only root, UID/GID 1000, init, no-new-privileges, all capabilities dropped, default seccomp, CPU 1, memory/swap 1 GiB, PID 128, 128 MiB tmp, private 16 MiB run tmpfs, log rotation and loopback-only ephemeral port. The only persistent mounts are two named own-owner volumes. No host bind, Docker socket, host namespace, privileged mode, Supabase network or legacy-home copy.
- Bounded `/tmp` explicitly permits executable mappings: the pinned official compressed native addon loader extracts `.node` libraries there. Docker tmpfs defaults made those mappings unusable until this was explicit. `/run/dsh` stays noexec. No privilege or sandbox escape was added.
- The child calls the unchanged pinned official `runProfile` entry with an allowlisted environment and an explicit immutable launch-environment snapshot. This avoids the CLI wrapper's automatic `.env` loading. HOME/DSH_HOME/agents home and cwd belong to the user. No host provider key, proxy, NODE_OPTIONS or administrator environment is inherited.
- `credentials.mjs` extends the actual installed official `CredentialProvider`. It implements reference resolve/describe/set/unset and read/describe/list/modify/delete record contracts through the scoped broker only. Modification exclusion spans asynchronous callbacks, uses expectedVersion CAS, never retries a rotating callback and preserves `undefined = untouched`. Notifications follow successful durable broker writes only. Broker failures reveal no response body/secret.
- Exact Loader IDs `llm-pi-ai` and `llm-deepseek` remain. The original local credentials row is disabled and a separate custom provider row is inserted. Shared DeepSeek account auth/onboarding and plugin installation/inventory/settings surfaces are disabled. Official Models remains; its automatic credential onboarding is disabled. The default model is explicitly unconfigured. Permission presets allow read-only/workspace-write, with approval `never` so escalation automatically fails. Workspace documents path is pinned under `/workspace`.
- The minimal child host imports only immutable static serving and official startup audit. It does not import the existing backend-aware host or read backend private configuration. It exports `packageRoot` and `registerPersonalFeatures(ctx,{packageRoot,brokerOrigin,capability})` for Task 3 scoped hooks. Native launch URL is written only to the private run tmpfs after startup audit. The pool reads it privately, bootstraps using public Host authority, retains the native cookie and returns it only to the trusted gateway.
- `build-personal-runtime.mjs` curates fresh context directories from the exact lock/manifests, four personal runtime files, approved static handler, compiled client and an approved browser-only subset of the verified prototype snapshot. No repo context, Windows node_modules, `.env`, private config, runtime receipt, tests, logs, verification artifacts or legacy home is copied. An exclusive shared build lock prevents concurrent builds. Optional `clientFile` / `METAONTOOS_PERSONAL_CLIENT_FILE` accepts only `.local/<named-staging-dir>/plugin/client.js` inside this integration. Build writes a safe `.local/personal-runtime-image.json` receipt with image ID/tag, client SHA and curated digest.

## Test-first evidence

Initial implementation stubs produced seven expected failures for scoped credential resolution, durable notifications, asynchronous refresh exclusion/CAS, one concurrent launch, separate owner resources, failure closure and owner validation. The image environment/composition/curation stubs then produced three expected failures. These became green with implementation.

Actual Docker startup exposed the tmpfs native-addon executable-mapping failure; a focused assertion first failed and then passed after the launch option changed. A repeated cold restore exposed forced removal racing the native session journal flush; a graceful-stop-before-remove regression assertion failed, then passed after adding `docker stop --time 10` before owned removal. A staged client override test failed because curation ignored an unsafe override, then passed after path validation was added. A separate manager lock test confirms the live owner cannot be stolen or launched twice.

Latest command (exit 0):

```text
node --test test/personal-runtime-credentials.test.mjs test/personal-runtime-image.test.mjs test/personal-runtime-pool.test.mjs test/static.test.mjs test/snapshot.test.mjs
17 tests; 17 pass; 0 fail; 0 skipped.
```

## Linux build and native smoke

Root's dependency-only build was allowed to finish before any full build. The dependency cache was reused. Since npm 12 skips dependency lifecycle scripts by default, the runtime image explicitly runs only the first-party `dsh-subprocess-local/scripts/ensure-spawn-helper.mjs` and verifies `node-pty`/`koffi` imports. The actual native PTY test also passed.

Latest image build (exit 0): `node scripts/build-personal-runtime.mjs`.

```text
tag: metaontoos-personal-dsh:0.2.1-alpha.2
imageId: sha256:25d3a93b6daad0b26a783aef951d3556d888754a9ff62ee40449d0544dd65f6f
context digest: 4bf9f1cb97b0f33166c2086d49535f6b20e396d9fe6c6ce7ccc73857ea03bcf2
client SHA256: 6786990414e4decdf596d7d3d11244949c7d089c4ac8f53fd7c56b061dbf96f7
```

Latest successful controlled smoke: `node scripts/smoke-personal-runtime.mjs`, run `smoke-01fce508`, exit 0. The controlled broker held only synthetic fixtures, wrote durable fixture state and implemented the same operation/CAS protocol. No production vault/backend secret and no external model key was used.

Proven through actual Docker/native RPC:

1. Two fresh native Linux homes boot, pass startup audit and exchange a private launch token for cookies signed for public authority `127.0.0.1:3103`.
2. Real inspect confirms read-only root, no bind mounts/privileged mode, two own volumes, memory/swap 1 GiB, one CPU, 128 PIDs, all capabilities dropped and no-new-privileges.
3. Official `settings/describe`, `settings/mutate`, `credentials/set` and `session/modelCatalog` configure distinct same-named custom routes; each composer catalog contains only its own synthetic model. Native key writes reach only the corresponding broker owner.
4. Native `session/create` and list produce an owner-only initialized session. Graceful cold stop/recreate restores its native model profile, own workspace marker and persisted session journal. This proves initialized native session history, not an actual inference conversation turn.
5. Native filesystem checks and actual sandboxed Bash see no other-owner marker, `/host` or Docker socket. Native confinement returns full enforcement; the Bash command executes its isolation checks, then its attempted home write fails with the native denial signature and produces no forbidden file. No privileged bypass is used.
6. Installed Linux `node-pty` starts Bash and returns the expected fixture output.

All smoke-created containers and per-owner networks were removed, including after failures. Successful-run volumes were removed. Eight earlier failed-start volumes were removed only after matching exact own run prefixes, ownership labels and no attached containers. Existing Supabase containers and canonical 3103 were not changed.

## Required remaining gates

- Task 3 must enforce current verified identity, revocation, namespace/method/preset/cwd policies and native cookie/token stripping over every HTTP/SSE/WS/upload/fallback channel; the cookie returned by the pool is server-private. Neither a separate container nor disabled menu authorizes browser access by itself.
- The client artifact above is the pre-Task-3 compiled client. Task 3 must build its removed-duplicate official Models UI and then rebuild the image using the staged exact client override before delivery. Task 3 feature hooks and their explicit source allowlist must also be added before that final build.
- No controlled or external model inference request has been sent by this Task 2 smoke. Task 4 must prove actual A/B provider consumption, native conversation turns/attachments/events and browser light/dark/mobile/relogin/expired-session behavior. Real external provider use remains user-key-dependent.
- Separate bridges and absent mounts are verified. Enforced provider egress allowlists, host-service denial/DNS-rebinding controls and portable hard named-volume disk quotas are not implemented/proven here. These remain explicit production gates; named volumes do not constitute disk quotas.
- The pool preserves durable volumes on stop/close; long-term volume retention, idle capacity/admission policy and production sizing remain deployment work.

## Files owned by Task 2

`personal-runtime/{Dockerfile,package.json,entrypoint.mjs,host.mjs,credentials.mjs}`, `src/personal-runtime-pool.mjs`, `scripts/{build-personal-runtime,smoke-personal-runtime}.mjs`, `test/personal-runtime-{credentials,image,pool}.test.mjs`, this report. No Task 1 backend or Task 3 gateway/client source was edited by this task.
