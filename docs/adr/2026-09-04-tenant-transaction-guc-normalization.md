# ADR: Canonical tenant transaction context GUCs

- **Status:** Accepted
- **Date:** 2026-09-04
- **Owners:** Control Plane DRI; Database Release DRI; platform architecture approver
- **Decision scope:** PostgreSQL transaction-local tenant, principal, and correlation context used by RLS-protected MetaPlatform services

## Context

The source-only `0001_platform_foundation` revision currently emits RLS policies using `current_setting('app.current_tenant_id', true)`. The Control Plane V1 plan requires every transaction to set `app.tenant_id`, `app.principal_id`, and `app.correlation_id` with `SET LOCAL`; the order-insight plan also requires the tenant context to be transaction-local and cleared between pooled borrowers. These are incompatible authority contracts. The repository rules prohibit silently retaining both names as ordinary application compatibility behavior.

No target-schema state was inspected or changed for this decision. Docker Desktop is unavailable on this workstation, and there is no evidence that the obsolete source revision has been applied to a real environment.

## Decision

1. `app.tenant_id`, `app.principal_id`, and `app.correlation_id` are the sole canonical PostgreSQL transaction context names.
2. Every protected transaction sets those values with `SET LOCAL`. RLS tenant policies read the tenant through `current_setting('app.tenant_id', true)::uuid`.
3. Correct the un-deployed `0001_platform_foundation` source before any deployment evidence exists. This correction changes no migration registry entry, receipt, target schema, or runtime DDL path.
4. Ordinary application paths must not set, read, mirror, or fall back to `app.current_tenant_id`. A compatibility alias would mask an authorization contract disagreement and is rejected.
5. If a real environment is later shown to have applied the obsolete `0001` source, do not treat this source correction as deployment remediation. First collect the applied revision, policy definitions, tenant data, active consumers, backup and rollback evidence; then approve and execute a separately versioned, controlled migration with target-environment validation, rollback and audit evidence.

## Consequences

- Control Plane, MVP services and foundation RLS share one tenant GUC spelling, while principal and correlation context remain available for authorization and audit boundaries.
- Connection pools must rely on transaction scoping; the required transaction tests must prove a subsequent borrower cannot inherit any context setting.
- This ADR does not claim that any database was upgraded, repaired, or validated. A real environment that already contains the obsolete policy remains a separate migration and release decision.

## Verification

- The foundation migration test verifies that emitted RLS policy DDL uses `current_setting('app.tenant_id', true)::uuid` for every foundation table.
- A regression assertion rejects the obsolete `app.current_tenant_id` alias in the `0001` revision source.
- The canonical migration-chain test, release-plan validation, and `git diff --check` remain required repository checks. Live-schema evidence requires an explicitly supplied, disposable target and is not substituted with a mock.
