# Sprint 0.2 Foundation Scope Alignment Design

**Status:** APPROVED FOR EXECUTION under the confirmed architecture, product scope, iterative delivery plan, and the user's standing authorization to execute without per-task approval.

## Purpose

Sprint 0.2 is the first greenfield engineering enabler. It must establish a tested foundation for the first Alembic revision and a non-business frontend state contract, while preserving the fixed PI-1 through PI-6 product scope. It does not introduce a product API, runtime authority, deployable platform stack, or a passed Gate.

## Conflict and explicit resolution

`SPRINT-0.2` declares zero product Requirements, zero Interface Registry records and no product surface. The database safety plan assigns `0001_platform_foundation` to `STORY-0.2-01`, but the ownership matrix also assigns later identity, Kubernetes migration-job, upgrade, PITR and GA files to that story. Those assignments contradict the Sprint outcome, PI ordering, and the rule that a table, column, API path and event subject each has one owner.

The authoritative scope is resolved as follows:

1. `STORY-0.2-01` owns only reusable non-product bootstrap assets, the `0001_platform_foundation` revision, its schema objects, its migration tests, and the non-business frontend state contract.
2. A reusable migration-job and release-evidence framework is owned by `STORY-0.3-01`; it may not claim a real target run or a passed Gate.
3. Supabase-to-Keycloak identity-chain implementation belongs to `STORY-1.1-01`; PI-0 only creates the neutral Subject mapping that it consumes.
4. Per-PI compatibility runners and receipt formats begin in `STORY-0.3-01` and are modified by each PI's owning Story when a real revision and consumer exist.
5. PITR, recovery and production-profile implementation belongs to `STORY-6.2-01`; database evidence aggregation and Platform GA belong to `STORY-6.3-01` under `acceptance/release/v1/`.

The ownership matrix must encode a single Create owner and explicit predecessor-based Modify records. It must add `column` and `migration-revision` kinds, and the validation rule must reject duplicate Create ownership while permitting an explicit, ordered successor modification.

| Create owner | Exact paths and records |
|---|---|
| `STORY-0.2-01` | `mate-platform-backend/pyproject.toml`, `mate-platform-backend/alembic.ini`, `mate-platform-backend/alembic/env.py`, `mate-platform-backend/alembic/versions/0001_platform_foundation.py`, `mate-platform-backend/packages/mate-tech-db/src/mate_tech_db/migration_contracts.py`, migration tests, `scripts/validate-migration-chain.ps1`, `metaplatform-frontend/package.json`, `metaplatform-frontend/tsconfig.json`, `metaplatform-frontend/vite.config.ts`, `metaplatform-frontend/apps/web/src/main.tsx`, and the foundation shell/test paths. |
| `STORY-0.3-01` | `infra/helm/charts/database-migration/`, `infra/policies/database-migration.rego`, migration image/job scripts, migration-job schema, `scripts/test-database-release.ps1`, N/N-1 and rollback test harnesses, and `acceptance/release/v1/migration-receipts.schema.json`. Each PI owner later modifies the runner only when its own revision and consumer exist. |
| `STORY-1.1-01` | Supabase Auth and Keycloak values, identity broker configuration, `supabase_broker.py`, identity/runtime-token tests, and the identity Gate. |
| `STORY-6.2-01` | database recovery runner, PITR and reconciliation tests, database-recovery schema and Gate, and the production-profile modification. |
| `STORY-6.3-01` | database release-evidence verifier, receipt-acceptance test, final-candidate and promotion-evidence modifications, and `acceptance/release/v1/platform-ga.yaml`. |

## Sprint 0.2 architecture

### Backend and migration foundation

Create a Python 3.12/Alembic package skeleton only. It exposes no FastAPI app, REST/OpenAPI route, MCP tool, A2A card, worker, service process or runtime state.

`0001_platform_foundation` creates only these database facts:

- `platform_tenants`;
- `platform_subjects` for Human, Service and Runtime identifiers, never human credentials;
- `policy_watermarks`;
- `audit_events`;
- `outbox_events` as a durable database table, never an in-memory writer;
- `migration_receipts`.

Tenant-scoped facts carry `tenant_id`; tenant RLS policies fail closed when the database tenant context is absent or different. The migration has a bounded downgrade that removes only `0001` objects. Application paths contain no DDL and no `create_all()`.

### Frontend foundation

Create a Vite/React/TypeScript strict shell with no product route, API client, authorization decision, Receipt or business mock-success flow. Its public contract is a typed, read-only rendering state: `EMPTY`, `LOADING`, `ERROR`, and `DEGRADED`. The shell is a future consumer scaffold, not a UI feature or evidence of an Interface Registry provider.

### Evidence and delivery state

Sprint Workflow remains an evidence projection. Sprint 0.2 starts with PRD, technical-design and structured ownership/migration inputs. Its Goal remains `PLANNED`; the evidence manifest is empty and `GATE-0` remains `ENABLER` / `PRE_DEPLOYMENT` / `NOT_EXERCISED`. Local unit or disposable-database tests are not a deployment, Gate pass, DELIVERABLE receipt, or GA claim.

## Boundaries and deferred work

The Sprint must not create `0002` through `0014`, control-plane or runtime tables, a real Supabase/Keycloak service, Kubernetes/Helm resources, production DDL, shared or platform Compose, a business frontend page, event publication, feature flags, or an approval/receipt authority. Those artifacts remain owned by their assigned future Stories.

An isolated disposable PostgreSQL target may be used only by a test runner after it is registered in the task plan. It is not a MetaPlatform deployment and must not touch existing databases, Docker projects, services, images or credentials.

## Verification contract

Before code, tests must reject: missing Sprint 0.2 workflow documents; duplicate or unordered ownership; invalid migration revision metadata; a non-foundation object in `0001`; runtime DDL markers; cross-tenant reads; a missing tenant RLS policy; unsupported frontend rendering state; and a frontend shell that exposes a product route.

After implementation, the affected governance, Python migration and frontend unit suites must pass. The release-plan, delivery-goal, Gate, release-schema and repository-baseline suites must also pass. Real target-environment, approval, recovery, rollback and Gate evidence remain explicitly absent rather than fabricated.

## Consequences

This resolution makes the first executable database and frontend foundations available without accelerating any PI-1 through PI-6 product capability. It replaces inconsistent path ownership with machine-verifiable sequencing, so later Sprint work can modify a known predecessor instead of silently claiming a second authority.
