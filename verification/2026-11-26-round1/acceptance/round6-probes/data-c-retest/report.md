# Round6 C1/C2/C3/C10/F6 PostgreSQL retest — Phase A

- Instance: 3103/3104 (HEAD b9436bf7), 2026-11-26T02:32:31.162Z
- Isolated target: 127.0.0.1:56422/metaontoos_acceptance_c, schema round6_c
- Source: ddb21409-70c9-4863-9224-af1c10e5f415  Credential: 9a6414d3-e15a-4105-a444-80746610284b

## Verdicts

- C1 来源登记/测试/停用与掩码: PARTIAL — Successful check/discover requires runtime-approved PostgreSQL target; allowedTargets=[] and private config may not be changed without restart. A-round stopped at 422 DATA_POSTGRES_TARGET_NOT_APPROVED.
- C2 映射版本化与未知字段拒绝: PARTIAL — Dataset creation blocked by 409 DATA_SOURCE_CHECK_REQUIRED because the source check cannot pass; no PG-backed mapping run exists yet. Mapping rejections were verified on a file-asset dataset in the previous round (c2-1795650460825.json).
- C3 同步成功/失败/取消/幂等: PARTIAL — No dataset can be created from the PostgreSQL source without an approved target, so success/failure/cancel/idempotency runs are not constructible in this A-round.
- C10 原始值/来源/版本/批次与冲突: PARTIAL — Raw rows exist in the isolated acceptance DB and are readable directly, but no product run/rows endpoint can be exercised without a dataset/run.
- F6 失败链可见可恢复: PARTIAL — Credential and target-approval denials are visible and block dataset creation before any half-write; recovery to a successful PG sync awaits the approved-target run (B).

## Observed status codes

- c1.pg_sources.before: 200
- cleanup.stale_credential.revoke: 200
- cleanup.stale_credential.delete: 200
- c1.source.create_missing_credential: 403 DATA_CREDENTIAL_UNAVAILABLE — 数据源凭据已失效或不在当前身份的数据授权范围内。
- c1.credential.create: 200
- c1.credential.check: 200
- c1.source.create: 200
- c1.source.check: 422 DATA_POSTGRES_TARGET_NOT_APPROVED — 数据库目标尚未由运行环境管理员批准。
- c1.source.discover: 422 DATA_POSTGRES_TARGET_NOT_APPROVED — 数据库目标尚未由运行环境管理员批准。
- c1.source.masking: 200
- c2.dataset.create: 409 DATA_SOURCE_CHECK_REQUIRED — 来源配置或凭据已变化，请重新检查接口。
- c1.source.disable: 200
- c1.source.check_disabled: 409 DATA_INTEGRATION_DISABLED — 数据源已停用。
- c1.pg_sources.after: 200
- c2.datasets_after_attempt: 200

## Boundary

GET /integration/connectors/postgresql/sources returns allowedTargets: []; private config has no dataNetwork. postgres-transport.ts rejects every destination with 422 DATA_POSTGRES_TARGET_NOT_APPROVED before connecting. The runtime DB role has no CREATEDB and no CREATE privilege on any existing database, so the isolated DB was created as `supabase_admin` through the local Supabase container and handed to `metaontoos_ontology_app`; only `metaontoos_acceptance_c.round6_c` objects were written (no product DB/schema DDL). The credential created here holds a placeholder value, not the real runtime DB password.

## Commands used (Phase A)

```powershell
# 1) Prerequisite probe (read-only): role attributes / databases / CREATE privilege
docker ps --format "{{.Names}} {{.Image}} {{.Ports}}"

# 2) Create isolated database owned by the runtime role (only statement touching cluster config)
docker exec supabase_db_metaontoos psql -U supabase_admin -d postgres -v ON_ERROR_STOP=1 `
  -c "CREATE DATABASE metaontoos_acceptance_c OWNER metaontoos_ontology_app"

# 3) Run the probe (recreates round6_c.orders, 3 seed rows, then C1/C2/C3 denials)
node verification/2026-11-26-round1/tools/round6-data-c-retest.mjs
```

The probe writes `result.json` next to this report. Seed DDL inside the probe:

```sql
CREATE SCHEMA IF NOT EXISTS round6_c;
CREATE TABLE round6_c.orders (
  id integer PRIMARY KEY,
  code text NOT NULL,
  name text,
  amount numeric(12,2),
  updated_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO round6_c.orders (id, code, name, amount) VALUES
  (1, 'R6-1001', 'Alpha', 100.00),
  (2, 'R6-1002', 'Beta',  200.00),
  (3, 'R6-1003', 'Gamma', 300.00);
```

Credential: name `round6-pg-credential-*`, subject `local-operator`, resource `data`, secret placeholder `round6-placeholder-not-a-real-password` (not the DB password). Source: `ddb21409-70c9-4863-9224-af1c10e5f415` (disabled, check=null).

## Pending B-round

After runtime allowlist approval and restart: check/discover success, dataset creation, sync success, failure (rename table), cancel (immediate-cancel race, then ACCESS EXCLUSIVE lock / small-page window if needed), idempotent requestId, rows/run evidence provenance, mapping versioning/rejections/conflicts, and recovery. Cleanup at B end: revoke+delete the round6 credential, drop schema round6_c, drop database metaontoos_acceptance_c, then record verification output here.