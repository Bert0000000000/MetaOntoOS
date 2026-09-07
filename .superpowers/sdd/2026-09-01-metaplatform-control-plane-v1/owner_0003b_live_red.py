"""Explicit disposable PostgreSQL RED, not owner/provider or rollback acceptance.

Breaks caught: missing real DDL, unsafe deployed ACLs/definers, missing relational
guards, and retained app INSERT. No source-text assertions, fabricated owner,
business seed, skip, or undefined-function-as-success fallback.
REQ-M03-ARTIFACTENVELOPE-READ; IF-REST-M03-LIFECYCLE; STORY-1.2-01.
"""

from __future__ import annotations

import os
import re
from collections.abc import Iterator
from pathlib import Path

import pytest
import sqlalchemy as sa
from alembic import command
from alembic.config import Config
from alembic.script import ScriptDirectory
from sqlalchemy import Connection, Engine
from sqlalchemy.engine import make_url

ROOT = Path(__file__).resolve().parents[3]
BASE = "0003a_control_seam_canonical_v1"
TARGET = "0003b_control_approval_owner_v1"
CP_ROLE = "metaplatform_control_plane_app"
CONTENT_OWNER = "metaplatform_artifact_content_owner"
APPROVAL_OWNER = "metaplatform_control_approval_owner"
TABLES = (
    "policy_evaluation_evidence", "approval_requests", "approval_votes",
    "approval_revocations", "policy_test_attestation_links",
    "artifact_content_bindings", "artifact_content_lifecycle_events",
    "artifact_content_lifecycle_state", "artifact_content_storage_jobs",
)
CP_TABLES = (
    "user_profiles", "user_preferences", "preference_candidates", "user_consents",
    "projection_revocations", "saved_views", "my_work_view_state", "identity_links",
    "organization_units", "positions_groups", "dynamic_roles", "permission_definitions",
    "permission_packages", "relationship_tuples", "policy_versions", "role_assignments",
    "sod_rules", "delegation_grants", "service_principals", "access_review_campaigns",
    "tenant_domains", "config_schemas", "tenant_configs", "config_releases",
    "feature_flags", "quotas", "dictionaries", "notification_channels",
    "notification_templates", "themes_locales", "retention_policies",
)
# Independent literal signature/owner contract from the content spec and seam ADR.
HELPERS = {
    "runtime_stage_policy_content(jsonb)": CONTENT_OWNER,
    "runtime_seal_policy_content(uuid,jsonb)": CONTENT_OWNER,
    "runtime_transition_artifact_content(text,bigint,text,jsonb,text)": CONTENT_OWNER,
    "runtime_get_artifact_content_binding(text,text)": CONTENT_OWNER,
    "runtime_request_artifact_storage_job(text,text,text)": CONTENT_OWNER,
    "runtime_claim_artifact_storage_job(uuid,bigint)": CONTENT_OWNER,
    "runtime_complete_artifact_storage_job(uuid,bigint,jsonb)": CONTENT_OWNER,
    "runtime_guard_artifact_content()": CONTENT_OWNER,
    "runtime_guard_artifact_content_projection()": CONTENT_OWNER,
    "runtime_issue_policy_evidence(jsonb)": APPROVAL_OWNER,
    "runtime_link_policy_test_attestation(text,text)": APPROVAL_OWNER,
    "runtime_lock_policy_artifact_context(jsonb)": "metaplatform_control_fence_owner",
}
CONTENT_COLUMNS = {
    "artifact_content_bindings": {
        "tenant_id": "uuid", "artifact_id": "uuid", "artifact_digest": "text",
        "slot": "text", "content_bytes_digest": "text", "content_schema_digest": "text",
        "content_length": "bigint", "storage_generation": "text", "storage_etag": "text",
        "retention_until": "timestamp with time zone", "legal_hold": "boolean",
        "run_id": "uuid", "lease_id": "uuid", "lease_epoch": "bigint",
    },
    "artifact_content_lifecycle_events": {
        "binding_digest": "text", "version": "bigint", "previous_version": "bigint",
        "event_type": "text", "digest": "text", "idempotency_key": "text",
        "occurred_at": "timestamp with time zone", "read_state": "text",
    },
    "artifact_content_lifecycle_state": {
        "binding_digest": "text", "version": "bigint", "event_digest": "text",
        "read_state": "text", "retention_until": "timestamp with time zone",
        "legal_hold": "boolean",
    },
    "artifact_content_storage_jobs": {
        "job_id": "uuid", "binding_digest": "text", "version": "bigint",
        "operation": "text", "state": "text", "worker_lease_epoch": "bigint",
        "expires_at": "timestamp with time zone", "storage_generation": "text",
    },
}


@pytest.fixture(scope="module")
def database() -> Iterator[Engine]:
    """Refuse ambient DBs; only the runner-created marked database may migrate."""
    suffix = os.environ.get("METAPLATFORM_0003B_RED_SUFFIX", "")
    assert re.fullmatch(r"[a-f0-9]{32}", suffix), "dedicated runner marker required"
    url = make_url(os.environ["METAPLATFORM_0003B_RED_DATABASE_URL"])
    assert url.host == "127.0.0.1" and url.port and url.port != 5432
    assert url.database == "metaplatform_0003b_red_" + suffix
    assert url.username == "postgres" and url.password is None
    engine = sa.create_engine(url, pool_size=1, max_overflow=0)
    try:
        with engine.begin() as con:
            marker = con.exec_driver_sql(
                "SELECT shobj_description(oid,'pg_database') FROM pg_database "
                "WHERE datname=current_database()"
            ).scalar_one()
            assert marker == "codex-0003b-live-red:" + suffix, "database marker mismatch"
            # Deployment-owned roles are fixture prerequisites, not migration success.
            roles = {
                CP_ROLE, "metaplatform_runtime_app", "metaplatform_runtime_executor",
                "metaplatform_runtime_maintenance", CONTENT_OWNER, APPROVAL_OWNER,
                "metaplatform_artifact_content_writer", "metaplatform_artifact_storage_worker",
                "metaplatform_artifact_policy_reader", "metaplatform_policy_attestor",
                "metaplatform_control_plane_storage", "metaplatform_control_database_executor",
                "metaplatform_control_fence_owner",
            }
            for role in sorted(roles):
                con.exec_driver_sql(
                    f"CREATE ROLE {role} NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE "
                    "NOINHERIT NOREPLICATION NOBYPASSRLS"
                )
        config = Config(str(ROOT / "mate-platform-backend/alembic.ini"))
        config.set_main_option("script_location", str(ROOT / "mate-platform-backend/alembic"))
        config.set_main_option("sqlalchemy.url", url.render_as_string(hide_password=False))
        config.set_main_option("path_separator", "os")
        command.upgrade(config, BASE)
        revisions = {item.revision for item in ScriptDirectory.from_config(config).walk_revisions()}
        if TARGET in revisions:
            command.upgrade(config, TARGET)
        yield engine
    finally:
        # No downgrade/replay is faked here. The runner removes its exact container.
        engine.dispose()


@pytest.fixture(scope="module")
def app(database: Engine) -> Iterator[Engine]:
    login = "cp0003b_" + os.environ["METAPLATFORM_0003B_RED_SUFFIX"]
    with database.begin() as con:
        con.exec_driver_sql(
            f"CREATE ROLE {login} LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE "
            "NOINHERIT NOREPLICATION NOBYPASSRLS"
        )
        con.exec_driver_sql(f"GRANT {CP_ROLE} TO {login}")
    engine = sa.create_engine(database.url.set(username=login), pool_size=1, max_overflow=0)
    try:
        with engine.connect() as con:
            assert con.exec_driver_sql("SELECT session_user").scalar_one() == login
            assert not con.exec_driver_sql(
                "SELECT rolsuper OR rolbypassrls OR rolcreaterole FROM pg_roles "
                "WHERE rolname=session_user"
            ).scalar_one()
            memberships = con.exec_driver_sql(
                "SELECT r.rolname FROM pg_roles r WHERE r.rolname<>session_user "
                "AND pg_has_role(session_user,r.oid,'MEMBER')"
            ).scalars().all()
            assert memberships == [CP_ROLE], "unexpected direct/transitive app membership"
        yield engine
    finally:
        engine.dispose()


def _table(con: Connection, table: str) -> int:
    oid = con.execute(sa.text("SELECT to_regclass(:name)::oid"), {"name": "public." + table}).scalar_one()
    assert oid is not None, f"OWNER_TABLE_MISSING: {table}"
    return int(oid)


def _function(con: Connection, signature: str) -> int:
    oid = con.execute(
        sa.text("SELECT to_regprocedure(:signature)::oid"), {"signature": "public." + signature}
    ).scalar_one()
    assert oid is not None, f"OWNER_HELPER_MISSING: {signature}; denial NOT_EXERCISED"
    return int(oid)


def test_real_baseline_and_constrained_login(database: Engine, app: Engine) -> None:
    with database.connect() as con:
        assert con.exec_driver_sql("SHOW server_version_num").scalar_one().startswith("16")
        assert con.exec_driver_sql("SELECT to_regclass('public.artifacts') IS NOT NULL").scalar_one()
        assert con.exec_driver_sql(
            "SELECT public.runtime_control_seam_json_v1('{\"value\":null}'::jsonb)"
        ).scalar_one() == '{"value":null}'
    with app.begin() as con:
        con.exec_driver_sql(f"SET LOCAL ROLE {CP_ROLE}")
        assert con.exec_driver_sql("SELECT current_user").scalar_one() == CP_ROLE


def test_migration_records_expected_head(database: Engine) -> None:
    with database.connect() as con:
        assert con.exec_driver_sql("SELECT version_num FROM alembic_version").scalars().all() == [TARGET]


def test_maintenance_rollback_attestation_is_deployment_owned(database: Engine) -> None:
    with database.connect() as con:
        assert con.exec_driver_sql(
            "SELECT to_regclass('public.maintenance_rollback_attestations') IS NOT NULL"
        ).scalar_one()
        assert con.exec_driver_sql(
            "SELECT to_regprocedure('public.runtime_record_maintenance_rollback_attestation(jsonb,text,text,text,text,text,timestamptz)') IS NOT NULL"
        ).scalar_one()
        assert con.exec_driver_sql(
            "SELECT to_regprocedure('public.runtime_assert_maintenance_rollback_attestation()') IS NOT NULL"
        ).scalar_one()
        projection_state = con.execute(sa.text(
            "SELECT c.relrowsecurity, c.relforcerowsecurity, r.rolname "
            "FROM pg_class c JOIN pg_roles r ON r.oid=c.relowner "
            "WHERE c.oid='public.maintenance_rollback_attestations'::regclass"
        )).one()
        assert tuple(projection_state) == (True, True, "metaplatform_control_fence_owner")
        assert con.execute(sa.text(
            "SELECT count(*) FROM pg_policies "
            "WHERE schemaname='public' AND tablename='maintenance_rollback_attestations' "
            "AND policyname='maintenance_rollback_attestations_fence_only'"
        )).scalar_one() == 1
        for procedure in (
            "public.runtime_current_maintenance_acl_digest()",
            "public.runtime_record_maintenance_rollback_attestation(jsonb,text,text,text,text,text,timestamptz)",
            "public.runtime_assert_maintenance_rollback_attestation()",
        ):
            proc_state = con.execute(sa.text(
                "SELECT p.prosecdef, p.proconfig::text "
                "FROM pg_proc p WHERE p.oid=to_regprocedure(:procedure)"
            ), {"procedure": procedure}).one()
            assert proc_state[0] is True
            assert "search_path=pg_catalog, public" in (proc_state[1] or "")
            assert "row_security=on" in (proc_state[1] or "") or procedure.endswith("acl_digest()")
        assert not con.execute(
            sa.text(
                "SELECT has_table_privilege(:role, 'public.maintenance_rollback_attestations', 'INSERT')"
            ),
            {"role": CP_ROLE},
        ).scalar_one()
        assert not con.execute(
            sa.text(
                "SELECT has_function_privilege(:role, 'public.runtime_record_maintenance_rollback_attestation(jsonb,text,text,text,text,text,timestamptz)', 'EXECUTE')"
            ),
            {"role": CP_ROLE},
        ).scalar_one()
        assert con.execute(
            sa.text(
                "SELECT has_function_privilege(:role, 'public.runtime_assert_maintenance_rollback_attestation()', 'EXECUTE')"
            ),
            {"role": CP_ROLE},
        ).scalar_one() is False


@pytest.mark.parametrize("table", TABLES)
def test_owner_tables_have_force_rls_and_an_installed_policy(database: Engine, table: str) -> None:
    with database.connect() as con:
        oid = _table(con, table)
        state = con.execute(sa.text(
            "SELECT relrowsecurity,relforcerowsecurity FROM pg_class WHERE oid=:oid"
        ), {"oid": oid}).one()
        assert tuple(state) == (True, True), f"RLS_NOT_FORCED: {table}"
        policies = con.execute(sa.text(
            "SELECT pg_get_expr(polqual,polrelid),pg_get_expr(polwithcheck,polrelid) "
            "FROM pg_policy WHERE polrelid=:oid"
        ), {"oid": oid}).all()
        assert policies, f"RLS_POLICY_MISSING: {table}"
        # Policy existence is structural evidence only; tenant behavior needs real owner rows.


@pytest.mark.parametrize("table", tuple(CONTENT_COLUMNS))
def test_content_columns_use_the_typed_contract(database: Engine, table: str) -> None:
    with database.connect() as con:
        oid = _table(con, table)
        rows = con.execute(sa.text(
            "SELECT attname,format_type(atttypid,atttypmod) FROM pg_attribute "
            "WHERE attrelid=:oid AND attnum>0 AND NOT attisdropped"
        ), {"oid": oid}).all()
        actual: dict[str, str] = {str(row[0]): str(row[1]) for row in rows}
        assert CONTENT_COLUMNS[table].items() <= actual.items(), f"COLUMN_CONTRACT_MISMATCH: {table}"


@pytest.mark.parametrize(("table", "columns"), [
    ("artifact_content_bindings", ("tenant_id", "artifact_digest", "slot")),
    ("artifact_content_bindings", ("tenant_id", "blob_locator", "storage_generation")),
    ("artifact_content_lifecycle_events", ("tenant_id", "binding_digest", "version", "digest")),
    ("artifact_content_storage_jobs", ("tenant_id", "idempotency_key")),
])
def test_content_uniqueness_is_installed(database: Engine, table: str, columns: tuple[str, ...]) -> None:
    with database.connect() as con:
        oid = _table(con, table)
        constraints = con.execute(sa.text(
            "SELECT ARRAY(SELECT a.attname FROM unnest(c.conkey) WITH ORDINALITY k(num,pos) "
            "JOIN pg_attribute a ON a.attrelid=c.conrelid AND a.attnum=k.num ORDER BY k.pos) "
            "FROM pg_constraint c WHERE c.conrelid=:oid AND c.contype IN ('p','u')"
        ), {"oid": oid}).scalars().all()
        assert columns in [tuple(item) for item in constraints], f"UNIQUE_CONTRACT_MISSING: {table}/{columns}"


@pytest.mark.parametrize(("table", "columns", "target", "target_columns"), [
    ("artifact_content_bindings", ("tenant_id", "artifact_id", "artifact_digest"),
     "artifacts", ("tenant_id", "id", "digest")),
    ("artifact_content_lifecycle_state", ("tenant_id", "binding_digest", "version", "event_digest"),
     "artifact_content_lifecycle_events", ("tenant_id", "binding_digest", "version", "digest")),
])
def test_content_composite_reference_is_restrict(
    database: Engine, table: str, columns: tuple[str, ...], target: str, target_columns: tuple[str, ...],
) -> None:
    with database.connect() as con:
        oid, target_oid = _table(con, table), _table(con, target)
        rows = con.execute(sa.text(
            "SELECT ARRAY(SELECT a.attname FROM unnest(c.conkey) WITH ORDINALITY k(num,pos) "
            "JOIN pg_attribute a ON a.attrelid=c.conrelid AND a.attnum=k.num ORDER BY k.pos), "
            "ARRAY(SELECT a.attname FROM unnest(c.confkey) WITH ORDINALITY k(num,pos) "
            "JOIN pg_attribute a ON a.attrelid=c.confrelid AND a.attnum=k.num ORDER BY k.pos), "
            "c.confdeltype FROM pg_constraint c WHERE c.conrelid=:oid "
            "AND c.confrelid=:target AND c.contype='f' AND c.convalidated"
        ), {"oid": oid, "target": target_oid}).all()
        assert any(tuple(r[0]) == columns and tuple(r[1]) == target_columns and r[2] == "r" for r in rows)


def test_lifecycle_projection_guard_is_deferred(database: Engine) -> None:
    with database.connect() as con:
        oid = _table(con, "artifact_content_lifecycle_state")
        helper = _function(con, "runtime_guard_artifact_content_projection()")
        assert con.execute(sa.text(
            "SELECT EXISTS(SELECT 1 FROM pg_trigger WHERE tgrelid=:oid AND tgfoid=:helper "
            "AND tgconstraint<>0 AND tgdeferrable AND tginitdeferred AND tgenabled<>'D')"
        ), {"oid": oid, "helper": helper}).scalar_one(), "DEFERRED_PROJECTION_GUARD_MISSING"


@pytest.mark.parametrize("signature", tuple(HELPERS))
def test_privileged_helper_has_exact_owner_and_safe_settings(database: Engine, signature: str) -> None:
    with database.connect() as con:
        oid = _function(con, signature)
        row = con.execute(sa.text(
            "SELECT p.prosecdef,r.rolname,p.proconfig,r.rolcanlogin,r.rolsuper,r.rolbypassrls, "
            "r.rolcreatedb,r.rolcreaterole,r.rolreplication, "
            "EXISTS(SELECT 1 FROM aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a "
            "WHERE a.grantee=0 AND a.privilege_type='EXECUTE') AS public_execute "
            "FROM pg_proc p JOIN pg_roles r ON r.oid=p.proowner WHERE p.oid=:oid"
        ), {"oid": oid}).one()
        assert row[0] and row[1] == HELPERS[signature]
        settings = {value.replace(" ", "") for value in (row[2] or [])}
        assert {"search_path=pg_catalog,public", "row_security=on"} <= settings
        assert not any(row[3:]), f"UNSAFE_OWNER_OR_PUBLIC_EXECUTE: {signature}"


@pytest.mark.parametrize("table", CP_TABLES)
def test_cp_app_has_no_direct_or_column_insert(database: Engine, table: str) -> None:
    with database.connect() as con:
        oid = _table(con, table)
        allowed = con.execute(sa.text(
            "SELECT has_table_privilege(:role,:oid,'INSERT') "
            "OR has_any_column_privilege(:role,:oid,'INSERT')"
        ), {"role": CP_ROLE, "oid": oid}).scalar_one()
        assert not allowed, f"UNATTESTED_APP_INSERT_REMAINS: {table}"


def test_constrained_app_zero_row_insert_is_privilege_denied(app: Engine) -> None:
    # Zero rows means no authority seed or audit/effect; this still requires SQL INSERT privilege.
    with app.connect() as con, con.begin() as transaction:
        con.exec_driver_sql(f"SET LOCAL ROLE {CP_ROLE}")
        with pytest.raises(sa.exc.DBAPIError) as failure, con.begin_nested():
            con.exec_driver_sql("INSERT INTO public.dynamic_roles SELECT * FROM public.dynamic_roles WHERE false")
        assert getattr(failure.value.orig, "sqlstate", None) == "42501", "not an INSERT privilege denial"
        transaction.rollback()


@pytest.mark.parametrize(("signature", "call"), [
    ("runtime_stage_policy_content(jsonb)", "runtime_stage_policy_content('{}'::jsonb)"),
    ("runtime_issue_policy_evidence(jsonb)", "runtime_issue_policy_evidence('{}'::jsonb)"),
    ("runtime_link_policy_test_attestation(text,text)", "runtime_link_policy_test_attestation('missing','red')"),
])
def test_app_cannot_execute_owner_only_helper(database: Engine, app: Engine, signature: str, call: str) -> None:
    with database.connect() as con:
        _function(con, signature)  # Missing function must be RED, not successful denial.
    with app.connect() as con, con.begin() as transaction:
        con.exec_driver_sql(f"SET LOCAL ROLE {CP_ROLE}")
        with pytest.raises(sa.exc.DBAPIError) as failure, con.begin_nested():
            con.exec_driver_sql("SELECT public." + call)
        assert getattr(failure.value.orig, "sqlstate", None) == "42501", "not an EXECUTE privilege denial"
        transaction.rollback()
