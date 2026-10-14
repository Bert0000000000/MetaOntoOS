# MetaOntoOS Local Services Installation Plan

> **For agentic workers:** Execute the installation in the current session, serializing service mutations and verifying the resulting runtime. Steps use checkbox syntax for tracking.

**Goal:** Complete the existing MetaOntoOS local Supabase development stack without losing its database or restarting other projects.

**Architecture:** Use installed Supabase CLI 2.115.0 and its matching images. Retain the existing `supabase_db_metaontoos` volume and `metaontoos-loopback` network; add PostgREST, Storage, imgproxy, postgres-meta and Studio. Keep the current dsh processes running.

**Tech Stack:** Docker Desktop Linux Engine, Supabase CLI 2.115.0, existing PostgreSQL 17, Auth and Kong.

**Spec:** `docs/architecture/technology-stack.md`, especially sections 2, 6, 8 and 10.

## Global Constraints

- Single Supabase PostgreSQL business database; do not install a separate PostgreSQL server.
- Preserve other projects' stopped containers, volumes and networks.
- Keep Realtime, Edge Runtime, analytics, pooler and local mail disabled until needed.
- Preserve authentication policy, TLS certificate and signing keys; do not print or commit credentials.
- Current runnable application is `integrations/dsh-workbench`; NestJS business services have no implementation entry point yet.
- Installation records and backups are outside Git at `D:\Hermes\Runtime\MetaOntoOS\service-installation-2026-10-14`.

## Task 1: Install the missing local foundation services

**Files:**
- Modify operator configuration: `D:\Hermes\Runtime\MetaOntoOS\desktop\supabase\config.toml`.
- Create recovery and verification records under the installation directory.
- Leave existing project source files and lockfiles unchanged.

**Consumes:** Existing healthy `supabase_db_metaontoos`, `supabase_auth_metaontoos`, `supabase_kong_metaontoos`, their volume, configuration and network.

**Produces:** Healthy PostgREST, Storage, imgproxy, postgres-meta and Studio, plus preserved original services and browser-safe connection configuration.

- [x] Verify initial missing behavior: no Storage/PostgREST/Studio containers; `storage.buckets` does not exist; public application table count and Auth user count are both zero.
- [x] Back up the original configuration and full database using `pg_dumpall --no-role-passwords`; snapshot current container ownership and volumes.
- [x] Enable `api.schemas=["public"]`, `api.extra_search_path=["public","extensions"]`, `storage.enabled=true`, `storage.image_transformation.enabled=true` and `studio.enabled=true`. Preserve authentication policy and signing keys.
- [x] Use `supabase stop --project-id metaontoos --workdir D:\Hermes\Runtime\MetaOntoOS\desktop`, without `--all` or `--no-backup`.
- [x] Start with the original workdir, `--network-id metaontoos-loopback` and `--exclude realtime,edge-runtime,logflare,vector,supavisor,mailpit`. Suppress credential-bearing CLI output. The CLI readiness check trusts the existing local CA through `NODE_EXTRA_CA_CERTS`.
- [x] Verify all eight installed containers, exact labels and loopback port bindings; confirm the original database volume remains mounted. Kong and Studio were recreated using their exact original images and preserved configuration, with explicit old-to-new ID mappings.
- [x] Verify Auth and REST endpoints, database metadata, Studio, and an isolated Storage upload/download/delete cycle; leave no test objects behind. REST RLS and private Storage denial checks passed; record counts matched before and after cleanup.
- [x] Confirm unrelated containers remain stopped and both original dsh listeners remain active with authentication protection. Save browser-safe public connection settings and the installation receipt.

## Task 2: Move Docker storage to D after the user reported C disk capacity pressure

**Target:** `D:\Docker\wsl\DockerDesktopWSL`.

- [x] Stop Docker Desktop completely and confirm both VHDX files are unmounted.
- [x] Copy the complete WSL directory offline without moving or deleting the original C files. Robocopy returned success code 1; two files copied with no failures or mismatches.
- [x] Verify source and target VHDX files using length and SHA256. Synchronize the last C changes while offline, comparing every block and independently hashing the final files.
- [x] Set Docker Desktop's supported `CustomWslDistroDir` to the direct D folder and move the `docker-desktop` distribution with native WSL `--manage --move`. Both VHDX files now use direct D paths. Retain the old C data file until runtime acceptance.
- [x] Resolve the D HDD startup timeout. The captured stack shows BuildKit snapshot reconstruction waiting for `fdatasync`; preserve the entire old BuildKit directory before rebuilding it offline. Images, containers, volumes and main containerd metadata were not directly modified by that maintenance step.
- [x] Restore the original engine identity and all 56 original container IDs before service port replacement; preserve all 38 volume names. Record six explicitly reviewed Desktop cluster additions and stop them without deleting their metadata. Read the MetaOntoOS database; confirm D storage is mounted and C is unmounted. Final runtime acceptance permits only the two recorded Kong/Studio port replacements.
- [x] Rehash the C source under an exclusive read handle, match the latest full-copy SHA256, rerun active-D/database verification, and delete only the exact old C `disk/docker_data.vhdx` plus empty known folders. Recovered 91,935,993,856 bytes (85.62 GiB). The small main VHDX was moved directly by WSL.

Migration records are outside Git at `D:\Hermes\Runtime\DockerMigration\2026-10-14`. The two earlier GUI migration attempts did not apply their new setting; their D copies are retained separately.

## Recovery

If startup fails, first diagnose the failed component and retry only the confirmed fix. If recovery is necessary, stop only the `metaontoos` CLI project, restore `config-before.toml`, then start the original three-service profile with exclusions. Do not delete database or storage volumes. The SQL backup is for recovery; do not restore it over the live database as a routine retry.

This is a local development installation. Enterprise login, backend authorization and the business action chain require separate implementation and acceptance.
