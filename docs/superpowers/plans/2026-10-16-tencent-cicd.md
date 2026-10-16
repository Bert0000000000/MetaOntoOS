# Tencent CI/CD Implementation Plan

**Goal:** Deploy MetaOntoOS to the existing Tencent server and automatically release successful main CI revisions.

**Architecture:** Independent persistent cloud runtime at `/srv/metaontoos`, with a restricted SSH release receiver and exact-commit GitHub workflow. The gateway remains loopback-only behind HTTPS; database and secrets survive application replacement.

**Tech Stack:** Node 24, NestJS, PostgreSQL, Supabase Auth, Docker, nginx, systemd, Python standard library, GitHub Actions.

**Spec:** `docs/superpowers/specs/2026-10-16-tencent-cicd-design.md`

- [x] Add validated public-origin selection and regression tests, preserving local defaults and all existing authorization.
- [x] Add `infra/tencent` configuration, idempotent private-secret generation, recorded/checksummed migrations, scoped backups, release switch, verification, and application rollback.
- [x] Add GitHub exact-CI gate, tracked-source bundle, restricted SSH receiver/client, installer, and command/extraction/gate failure tests.
- [ ] Verify locally, review changes, push a PR, verify hosted checks and merge the approved deployment work.
- [ ] Back up old cloud state; install approved restricted CI access and private runtime; deploy exact main and verify server/public revision, auth boundary and persisted readback.
- [ ] Present exact remaining cleanup items and account initialization handoff if needed; record evidence and limitations.

Execution evidence: 899 source tests passed including the HTTPS authority integration regression. Website build and frontend/integration/backend typechecks passed. Linux tests exercise conditional installer and verification failure propagation (2), transport/controller/gate behavior (27), and private configuration/proxy behavior (5). Review fixed container initializer permissions, superuser backup identity, rollback error propagation and active-revision receipts, stale-event queue cancellation and rollback/dedup evidence. Old cloud inventory has27 containers; logical PostgreSQL backup is58,291,161 bytes under the old deployment's private backups directory. Existing services remain running. Dedicated CI-key installation awaits action-time permission; no cloud MetaOntoOS services or key have been installed yet.
