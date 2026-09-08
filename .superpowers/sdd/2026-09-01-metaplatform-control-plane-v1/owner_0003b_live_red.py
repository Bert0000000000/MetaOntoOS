"""Explicit disposable PostgreSQL RED, not owner/provider or rollback acceptance.

Breaks caught: missing real DDL, unsafe deployed ACLs/definers, missing relational
guards, and retained app INSERT. No source-text assertions, fabricated owner,
business seed, skip, or undefined-function-as-success fallback.
REQ-M03-ARTIFACTENVELOPE-READ; IF-REST-M03-LIFECYCLE; STORY-1.2-01.
"""

from __future__ import annotations

import json
import os
import re
import uuid
from collections.abc import Iterator
from datetime import UTC, datetime, timedelta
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
APPROVAL_FACT_TABLES = (
    "policy_evaluation_evidence",
    "approval_requests",
    "approval_votes",
    "approval_revocations",
)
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
    "runtime_guard_control_approval_fact()": APPROVAL_OWNER,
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


def _seed_reader_binding(database: Engine) -> tuple[str, str, str]:
    """Create two valid owner facts for reader positive/isolation checks."""
    tenant_a = uuid.UUID("00000000-0000-0000-0000-0000000000a1")
    tenant_b = uuid.UUID("00000000-0000-0000-0000-0000000000b1")
    now = datetime.now(UTC)
    with database.begin() as con:
        if con.execute(sa.text(
            "SELECT EXISTS (SELECT 1 FROM artifact_content_bindings "
            "WHERE tenant_id=:tenant AND artifact_digest=:digest)"
        ), {"tenant": tenant_a, "digest": "a" * 64}).scalar_one():
            return str(tenant_a), "a" * 64, "c" * 64
        for tenant, code in ((tenant_a, "reader-a"), (tenant_b, "reader-b")):
            con.execute(sa.text("INSERT INTO platform_tenants (tenant_id, tenant_code, tenant_name) VALUES (:tenant, :code, :name)"), {"tenant": tenant, "code": code, "name": code})
            for kind, locator in (("human", f"{code}-human"), ("employee", f"{code}-employee")):
                con.execute(sa.text("INSERT INTO platform_subjects (subject_id, tenant_id, subject_type, subject_locator) VALUES (:id, :tenant, :kind, :locator)"), {"id": uuid.uuid5(tenant, locator), "tenant": tenant, "kind": kind, "locator": locator})
        for tenant in (tenant_a, tenant_b):
            human = uuid.uuid5(tenant, f"reader-{'a' if tenant == tenant_a else 'b'}-human")
            employee = uuid.uuid5(tenant, f"reader-{'a' if tenant == tenant_a else 'b'}-employee")
            run_id = uuid.uuid5(tenant, "run")
            digest = ("a" if tenant == tenant_a else "b") * 64
            con.exec_driver_sql(f"SET LOCAL app.tenant_id = '{tenant}'")
            con.exec_driver_sql(f"SET LOCAL app.principal_id = '{human}'")
            con.exec_driver_sql(f"SET LOCAL app.correlation_id = '{uuid.uuid5(tenant, 'correlation')}'")
            for policy_key in ("runtime.authorization", "runtime.relationship", "runtime.revocation"):
                con.execute(sa.text("INSERT INTO policy_watermarks (tenant_id, policy_key, watermark_value) VALUES (:tenant, :key, 1)"), {"tenant": tenant, "key": policy_key})
            # The upstream runtime graph has its own provider contract.  This
            # reader test seeds only the parent identity needed by the FK; do
            # not weaken the content-owner tables or their reader execution.
            con.exec_driver_sql("SET LOCAL session_replication_role = replica")
            con.execute(sa.text("""
                INSERT INTO employee_runs
                  (tenant_id, id, natural_key, idempotency_operation, idempotency_key, fact_digest,
                   created_by, updated_by, run_key, human_subject_id, employee_subject_id,
                   business_session_id, work_item_id, employee_instance_id, employee_version_id,
                   employee_version_digest, assignment_id, assignment_digest, ontology_digest,
                   model_policy_digest, knowledge_policy_digest, memory_policy_digest,
                   capability_catalog_digest, authorization_digest, configuration_digest,
                   policy_watermark, relationship_watermark, revocation_watermark, state, lease_epoch,
                   scopes, budget, deadline)
                VALUES (:tenant, :run_id, 'reader-run', 'TEST', 'reader-run', :digest,
                        :human, :human, 'reader-run', :human, :employee,
                        :session_id, :work_item_id, :instance_id, :version_id,
                        :digest, :assignment_id, :digest, :digest, :digest, :digest,
                        :digest, :digest, :digest, :digest,
                        'p', 'r', 'v', 'RUNNING', 1, '["read"]'::jsonb, 1, :deadline)
            """), {"tenant": tenant, "run_id": run_id, "digest": digest, "human": human, "employee": employee, "session_id": uuid.uuid5(tenant, "session"), "work_item_id": uuid.uuid5(tenant, "work-item"), "instance_id": uuid.uuid5(tenant, "instance"), "version_id": uuid.uuid5(tenant, "version"), "assignment_id": uuid.uuid5(tenant, "assignment"), "deadline": now + timedelta(minutes=5)})
            con.execute(sa.text("""
                INSERT INTO execution_leases
                  (tenant_id, id, natural_key, idempotency_operation, idempotency_key, fact_digest,
                   created_by, updated_by, run_id, host_session_id, epoch, issued_at, expires_at)
                VALUES (:tenant, :lease_id, 'reader-lease', 'TEST', 'reader-lease', :digest,
                        :human, :human, :run_id, :host_session, 1, :issued_at, :expires_at)
            """), {"tenant": tenant, "lease_id": uuid.uuid5(tenant, "lease"), "digest": digest,
                   "human": human, "run_id": run_id, "host_session": uuid.uuid5(tenant, "host"),
                   "issued_at": now, "expires_at": now + timedelta(minutes=5)})
            con.execute(sa.text("""
                INSERT INTO host_sessions
                  (tenant_id, id, natural_key, idempotency_operation, idempotency_key, fact_digest,
                   created_by, updated_by, business_session_id, human_subject_id, employee_subject_id,
                   authorization_digest, policy_watermark, relationship_watermark, revocation_watermark,
                   host_session_key, host, host_version, connector_instance_id, state, state_version,
                   opened_at, expires_at)
                VALUES (:tenant, :host_session, 'reader-host', 'TEST', 'reader-host', :digest,
                        :human, :human, :business_session, :human, :employee, :digest,
                        'p', 'r', 'v', 'reader-host-key', 'codex', '1', :connector,
                        'ACTIVE', 0, :opened_at, :expires_at)
            """), {"tenant": tenant, "host_session": uuid.uuid5(tenant, "host"), "digest": digest,
                   "human": human, "employee": employee, "business_session": uuid.uuid5(tenant, "session"),
                   "connector": uuid.uuid5(tenant, "connector"), "opened_at": now,
                   "expires_at": now + timedelta(minutes=5)})
            artifact_id = uuid.uuid5(tenant, "artifact")
            con.execute(sa.text("""
                INSERT INTO artifacts
                  (tenant_id, id, natural_key, idempotency_operation, idempotency_key, fact_digest,
                   created_by, updated_by, run_id, business_session_id, work_item_id,
                   artifact_type, digest, employee_version_digest, ontology_digest, payload)
                VALUES (:tenant, :id, 'reader-artifact', 'TEST', 'reader-artifact', :digest,
                        :human, :human, :run_id, :session_id, :work_item_id,
                        'POLICY_DOCUMENT', :digest, :digest, :digest, '{}'::jsonb)
            """), {"tenant": tenant, "id": artifact_id, "digest": digest, "human": human, "run_id": run_id, "session_id": uuid.uuid5(tenant, "session"), "work_item_id": uuid.uuid5(tenant, "work-item")})
            con.exec_driver_sql("SET LOCAL session_replication_role = origin")
            con.execute(sa.text("""
                INSERT INTO artifact_content_bindings
                  (tenant_id, artifact_id, artifact_digest, slot, content_bytes_digest, content_schema_digest,
                   content_length, content_media_type, content_schema_version, content_kind, blob_locator,
                   storage_generation, storage_etag, retention_until, legal_hold, human_subject_id,
                   employee_subject_id, run_id, lease_id, lease_epoch, host_session_id,
                   authenticated_context_digest, policy_digest, command_digest, idempotency_key)
                VALUES (:tenant, :artifact_id, :digest, 'PRIMARY', :digest, :digest, 7,
                        'application/json', '1', 'policy', :locator, 'g1', 'e1', :retention, false,
                        :human, :employee, :run_id, :lease_id, 1, :host_session,
                        :digest, :digest, :digest, :idempotency)
            """), {"tenant": tenant, "artifact_id": artifact_id, "digest": digest, "locator": f"reader/{tenant}/one", "retention": now + timedelta(minutes=5), "human": human, "employee": employee, "run_id": run_id, "lease_id": uuid.uuid5(tenant, "lease"), "host_session": uuid.uuid5(tenant, "host"), "idempotency": f"binding-{tenant}"})
            event_digest = ("c" if tenant == tenant_a else "d") * 64
            con.execute(sa.text("""
                INSERT INTO artifact_content_lifecycle_events
                  (tenant_id, binding_digest, version, previous_version, event_type, retention_until,
                   legal_hold, read_state, human_subject_id, employee_subject_id, run_id, lease_id,
                   lease_epoch, authenticated_context_digest, policy_digest, command_digest,
                   idempotency_key, digest)
                VALUES (:tenant, :digest, 1, 0, 'SEALED', :retention, false, 'SEALED', :human,
                        :employee, :run_id, :lease_id, 1, :digest, :digest, :digest, :idempotency, :event_digest)
            """), {"tenant": tenant, "digest": digest, "retention": now + timedelta(minutes=5), "human": human, "employee": employee, "run_id": run_id, "lease_id": uuid.uuid5(tenant, "lease"), "idempotency": f"event-{tenant}", "event_digest": event_digest})
            # The migration's deferred projection guard is covered by the
            # owner catalog tests; bypass it here only to isolate reader
            # lifecycle visibility from the upstream event provider.
            con.exec_driver_sql("SET LOCAL session_replication_role = replica")
            con.execute(sa.text("""
                INSERT INTO artifact_content_lifecycle_state
                  (tenant_id, binding_digest, version, event_digest, read_state, retention_until, legal_hold)
                VALUES (:tenant, :digest, 1, :event_digest, 'SEALED', :retention, false)
            """), {"tenant": tenant, "digest": digest, "event_digest": event_digest, "retention": now + timedelta(minutes=5)})
            con.exec_driver_sql("SET LOCAL session_replication_role = origin")
    return str(tenant_a), "a" * 64, "c" * 64


def _seed_policy_evaluation_evidence(database: Engine) -> tuple[str, uuid.UUID]:
    tenant_value, _, _ = _seed_reader_binding(database)
    tenant = uuid.UUID(tenant_value)
    evidence_id = uuid.uuid5(tenant, "immutable-policy-evidence")
    human = uuid.uuid5(tenant, "reader-a-human")
    employee = uuid.uuid5(tenant, "reader-a-employee")
    now = datetime.now(UTC)
    with database.begin() as con:
        con.execute(
            sa.text(
                """
                INSERT INTO public.policy_evaluation_evidence
                  (tenant_id, id, natural_key, idempotency_operation, idempotency_key,
                   fact_digest, created_by, updated_by, evidence_id, producer_id,
                   producer_implementation_digest, consumer_login, correlation_id,
                   evaluated_at, expires_at, purpose, authenticated_human_id,
                   authenticated_employee_id, actor_run_id, actor_lease_id,
                   actor_lease_epoch, actor_host_session_id, authentication_expires_at,
                   command_digest, source_digest, policy_watermark,
                   relationship_watermark, revocation_watermark, allow, deny, risk,
                   risk_basis_digest, reviewer_rule, payload)
                VALUES
                  (:tenant, :evidence_id, 'immutable-policy-evidence', 'TEST',
                   'immutable-policy-evidence', :fact_digest, :human, :human,
                   :evidence_id, 'disposable-policy-producer', :producer_digest,
                   'disposable-approval-owner', :correlation_id, :evaluated_at,
                   :expires_at, 'OPERATION', :human, :employee, :run_id, :lease_id,
                   1, :host_session_id, :expires_at, :command_digest, :source_digest,
                   'p', 'r', 'v', true, false, 'R1', :risk_basis_digest,
                   CAST(:reviewer_rule AS jsonb), '{}'::jsonb)
                ON CONFLICT (tenant_id, id) DO NOTHING
                """
            ),
            {
                "tenant": tenant,
                "evidence_id": evidence_id,
                "fact_digest": "e" * 64,
                "human": human,
                "employee": employee,
                "producer_digest": "b" * 64,
                "correlation_id": uuid.uuid5(tenant, "immutable-evidence-correlation"),
                "evaluated_at": now,
                "expires_at": now + timedelta(minutes=5),
                "run_id": uuid.uuid5(tenant, "run"),
                "lease_id": uuid.uuid5(tenant, "lease"),
                "host_session_id": uuid.uuid5(tenant, "host"),
                "command_digest": "c" * 64,
                "source_digest": "d" * 64,
                "risk_basis_digest": "f" * 64,
                "reviewer_rule": json.dumps(
                    {
                        "mode": "NONE",
                        "required_approvals": 0,
                        "eligible_reviewer_ids": [],
                        "excluded_subject_ids": [],
                        "sod_rule_refs": [],
                        "target_subject_ids": [],
                        "creator_subject_ids": [],
                    }
                ),
            },
        )
    return tenant_value, evidence_id


@pytest.mark.parametrize("table", APPROVAL_FACT_TABLES)
def test_approval_fact_tables_have_approval_owned_immutable_guard(
    database: Engine, table: str,
) -> None:
    """Break caught: an approval-owner fact table accepts UPDATE or DELETE."""
    with database.connect() as con:
        oid = _table(con, table)
        rows = con.execute(
            sa.text(
                "SELECT p.proname, owner.rolname, p.prosecdef, p.proconfig, "
                "t.tgenabled, t.tgtype "
                "FROM pg_trigger t "
                "JOIN pg_proc p ON p.oid=t.tgfoid "
                "JOIN pg_roles owner ON owner.oid=p.proowner "
                "WHERE t.tgrelid=:oid AND NOT t.tgisinternal "
                "AND p.proname='runtime_guard_control_approval_fact'"
            ),
            {"oid": oid},
        ).all()
        assert len(rows) == 1, f"APPROVAL_IMMUTABLE_GUARD_MISSING: {table}"
        row = rows[0]
        assert row.proname == "runtime_guard_control_approval_fact"
        assert row.rolname == APPROVAL_OWNER and row.prosecdef
        settings = {value.replace(" ", "") for value in (row.proconfig or [])}
        assert {"search_path=pg_catalog,public", "row_security=on"} <= settings
        assert row.tgenabled != "D"
        assert row.tgtype & 1 and row.tgtype & 2
        assert row.tgtype & 8 and row.tgtype & 16


def test_policy_evaluation_evidence_rejects_update_and_delete(
    database: Engine,
) -> None:
    """Break caught: immutable evidence can be rewritten or erased by maintenance SQL."""
    tenant, evidence_id = _seed_policy_evaluation_evidence(database)
    statements = (
        (
            "UPDATE public.policy_evaluation_evidence "
            "SET payload=CAST(:changed_payload AS jsonb) "
            "WHERE tenant_id=:tenant AND id=:evidence_id"
        ),
        (
            "DELETE FROM public.policy_evaluation_evidence "
            "WHERE tenant_id=:tenant AND id=:evidence_id"
        ),
    )
    for statement in statements:
        with database.connect() as con:
            transaction = con.begin()
            try:
                with pytest.raises(sa.exc.DBAPIError, match="immutable control approval fact"):
                    con.execute(
                        sa.text(statement),
                        {
                            "tenant": tenant,
                            "evidence_id": evidence_id,
                            "changed_payload": '{"changed":true}',
                        },
                    )
            finally:
                transaction.rollback()
    with database.connect() as con:
        row = con.execute(
            sa.text(
                "SELECT fact_digest, payload FROM public.policy_evaluation_evidence "
                "WHERE tenant_id=:tenant AND id=:evidence_id"
            ),
            {"tenant": tenant, "evidence_id": evidence_id},
        ).one()
        assert row.fact_digest == "e" * 64
        assert row.payload == {}


def test_policy_reader_returns_only_current_readable_lifecycle_and_hides_other_tenants(database: Engine) -> None:
    tenant_a, digest_a, _ = _seed_reader_binding(database)
    with database.begin() as con:
        con.exec_driver_sql(f"SET LOCAL app.tenant_id = '{tenant_a}'")
        con.exec_driver_sql("SET LOCAL metaplatform.tenant_id = '00000000-0000-0000-0000-0000000000b1'")
        con.exec_driver_sql("SET LOCAL ROLE metaplatform_artifact_content_owner")
        assert con.execute(sa.text("SELECT count(*) FROM artifact_content_lifecycle_events WHERE binding_digest=:digest"), {"digest": digest_a}).scalar_one() == 1
    suffix = os.environ["METAPLATFORM_0003B_RED_SUFFIX"]
    login = "policy_reader_" + suffix
    with database.begin() as con:
        con.exec_driver_sql(f"CREATE ROLE {login} LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS")
        con.exec_driver_sql(f"GRANT metaplatform_artifact_policy_reader TO {login}")
    reader = sa.create_engine(database.url.set(username=login), pool_size=1, max_overflow=0)
    try:
        with reader.begin() as con:
            con.exec_driver_sql(f"SET LOCAL app.tenant_id = '{tenant_a}'")
            con.exec_driver_sql("SET LOCAL ROLE metaplatform_artifact_policy_reader")
            value = con.execute(sa.text("SELECT public.runtime_get_artifact_content_binding(:digest, 'PRIMARY')"), {"digest": digest_a}).scalar_one()
            assert value["artifact_digest"] == digest_a
        with reader.begin() as con:
            con.exec_driver_sql(f"SET LOCAL metaplatform.tenant_id = '{tenant_a}'")
            con.exec_driver_sql("SET LOCAL ROLE metaplatform_artifact_policy_reader")
            with pytest.raises(sa.exc.DBAPIError, match="ARTIFACT_NOT_AVAILABLE"):
                con.execute(sa.text("SELECT public.runtime_get_artifact_content_binding(:digest, 'PRIMARY')"), {"digest": digest_a}).scalar_one()
        with database.begin() as con:
            con.exec_driver_sql(f"SET LOCAL app.tenant_id = '{tenant_a}'")
            con.execute(sa.text("UPDATE artifact_content_lifecycle_state SET read_state='WITHDRAWN' WHERE tenant_id=:tenant AND binding_digest=:digest"), {"tenant": tenant_a, "digest": digest_a})
        with reader.begin() as con:
            con.exec_driver_sql(f"SET LOCAL app.tenant_id = '{tenant_a}'")
            con.exec_driver_sql("SET LOCAL ROLE metaplatform_artifact_policy_reader")
            with pytest.raises(sa.exc.DBAPIError, match="ARTIFACT_NOT_AVAILABLE"):
                con.execute(sa.text("SELECT public.runtime_get_artifact_content_binding(:digest, 'PRIMARY')"), {"digest": digest_a}).scalar_one()
        with database.begin() as con:
            con.exec_driver_sql(f"SET LOCAL app.tenant_id = '{tenant_a}'")
            con.execute(sa.text("UPDATE artifact_content_lifecycle_state SET read_state='RETAINED', retention_until=timezone('utc', now()) - interval '1 second' WHERE tenant_id=:tenant AND binding_digest=:digest"), {"tenant": tenant_a, "digest": digest_a})
        with reader.begin() as con:
            con.exec_driver_sql(f"SET LOCAL app.tenant_id = '{tenant_a}'")
            con.exec_driver_sql("SET LOCAL ROLE metaplatform_artifact_policy_reader")
            with pytest.raises(sa.exc.DBAPIError, match="ARTIFACT_NOT_AVAILABLE"):
                con.execute(sa.text("SELECT public.runtime_get_artifact_content_binding(:digest, 'PRIMARY')"), {"digest": digest_a}).scalar_one()
        with reader.begin() as con:
            con.exec_driver_sql(f"SET LOCAL app.tenant_id = '{tenant_a}'")
            con.exec_driver_sql("SET LOCAL ROLE metaplatform_artifact_policy_reader")
            with pytest.raises(sa.exc.DBAPIError, match="ARTIFACT_NOT_AVAILABLE"):
                con.execute(sa.text("SELECT public.runtime_get_artifact_content_binding(:digest, 'PRIMARY')"), {"digest": "b" * 64}).scalar_one()
        with reader.begin() as con:
            con.exec_driver_sql(f"SET LOCAL metaplatform.tenant_id = '{tenant_a}'")
            con.exec_driver_sql("SET LOCAL ROLE metaplatform_artifact_policy_reader")
            with pytest.raises(sa.exc.DBAPIError):
                con.execute(sa.text("SELECT * FROM public.artifact_content_storage_jobs")).all()
    finally:
        reader.dispose()


def test_transition_retained_is_a_real_owner_cas_fact(database: Engine) -> None:
    """RED: the current 0003b provider gate cannot create lifecycle facts."""
    tenant, digest, _ = _seed_reader_binding(database)
    suffix = os.environ["METAPLATFORM_0003B_RED_SUFFIX"]
    login = "content_writer_transition_" + suffix
    with database.begin() as con:
        con.exec_driver_sql(
            f"CREATE ROLE {login} LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE "
            "NOINHERIT NOREPLICATION NOBYPASSRLS"
        )
        con.exec_driver_sql(f"GRANT metaplatform_artifact_content_writer TO {login}")
        row = con.execute(sa.text(
            "SELECT b.human_subject_id, b.employee_subject_id, b.run_id, b.lease_id, b.lease_epoch, "
            "b.host_session_id, b.content_bytes_digest, b.content_schema_digest, b.content_length, "
            "b.content_media_type, b.content_schema_version, b.content_kind, b.blob_locator, "
            "b.storage_generation, b.storage_etag, "
            "r.lease_epoch AS run_epoch, l.epoch AS lease_epoch_fact, l.expires_at "
            "FROM artifact_content_bindings b "
            "JOIN employee_runs r ON r.tenant_id=b.tenant_id AND r.id=b.run_id "
            "JOIN execution_leases l ON l.tenant_id=b.tenant_id AND l.id=b.lease_id "
            "WHERE b.tenant_id=:tenant AND b.artifact_digest=:digest"
        ), {"tenant": tenant, "digest": digest}).one()
        assert row.lease_epoch == row.run_epoch == row.lease_epoch_fact == 1
        assert row.expires_at > datetime.now(UTC)
        # The reader cases intentionally mutate this shared disposable fixture;
        # restore the sealed/version-1 projection before the owner transition.
        con.exec_driver_sql(f"SET LOCAL app.tenant_id = '{tenant}'")
        con.execute(sa.text(
            "UPDATE artifact_content_lifecycle_state "
            "SET version=1, read_state='SEALED', retention_until=:retention, legal_hold=false "
            "WHERE tenant_id=:tenant AND binding_digest=:digest"
        ), {"tenant": tenant, "digest": digest, "retention": datetime.now(UTC) + timedelta(minutes=10)})
    writer = sa.create_engine(database.url.set(username=login), pool_size=1, max_overflow=0)
    input_payload = {
        "tenant_id": tenant,
        "idempotency_key": "transition-retain-once",
        "human_subject_id": str(row.human_subject_id),
        "employee_subject_id": str(row.employee_subject_id),
        "run_id": str(row.run_id),
        "lease_id": str(row.lease_id),
        "lease_epoch": 1,
        "host_session_id": str(row.host_session_id),
        "content_bytes_digest": row.content_bytes_digest,
        "content_schema_digest": row.content_schema_digest,
        "content_length": row.content_length,
        "content_media_type": row.content_media_type,
        "content_schema_version": row.content_schema_version,
        "content_kind": row.content_kind,
        "blob_locator": row.blob_locator,
        "storage_generation": row.storage_generation,
        "storage_etag": row.storage_etag,
        "authenticated_context_digest": "f" * 64,
        "policy_digest": "d" * 64,
        "approval_digest": None,
        "retention_until": "2099-01-01T00:00:00+00:00",
        "legal_hold": False,
    }
    command_payload = {
        "operation": "transition_artifact_content",
        "tenant_id": tenant,
        "selector": digest,
        "expected_state_version": 1,
        "event_type": "RETAINED",
        "retention_until": input_payload["retention_until"],
        "legal_hold": False,
        "human_subject_id": input_payload["human_subject_id"],
        "employee_subject_id": input_payload["employee_subject_id"],
        "run_id": input_payload["run_id"],
        "lease_id": input_payload["lease_id"],
        "lease_epoch": 1,
        "host_session_id": input_payload["host_session_id"],
        "authenticated_context_digest": input_payload["authenticated_context_digest"],
        "policy_digest": input_payload["policy_digest"],
        "approval_digest": None,
        "content_bytes_digest": input_payload["content_bytes_digest"],
        "content_schema_digest": input_payload["content_schema_digest"],
        "content_length": input_payload["content_length"],
        "content_media_type": input_payload["content_media_type"],
        "content_schema_version": input_payload["content_schema_version"],
        "content_kind": input_payload["content_kind"],
        "blob_locator": input_payload["blob_locator"],
        "storage_generation": input_payload["storage_generation"],
        "storage_etag": input_payload["storage_etag"],
    }
    def digest_for(payload: dict[str, object]) -> str:
        with database.connect() as con:
            return str(con.execute(sa.text(
                "SELECT public.runtime_control_seam_digest_v1("
                "'artifact-content-command', '1.0', CAST(:payload AS jsonb))"
            ), {"payload": json.dumps(payload)}).scalar_one())

    input_payload["command_digest"] = digest_for(command_payload)
    command_digest = input_payload["command_digest"]
    try:
        with writer.begin() as con:
            con.exec_driver_sql(f"SET LOCAL app.tenant_id = '{tenant}'")
            con.exec_driver_sql(f"SET LOCAL app.principal_id = '{row.human_subject_id}'")
            con.exec_driver_sql("SET LOCAL ROLE metaplatform_artifact_content_writer")
            with pytest.raises(sa.exc.DBAPIError, match="authenticated lifecycle context required"):
                con.execute(sa.text(
                    "SELECT public.runtime_transition_artifact_content(:selector, 1, 'RETAINED', CAST(:input AS jsonb), :command)"
                ), {"selector": digest, "input": json.dumps(input_payload), "command": command_digest}).scalar_one()
        with writer.begin() as con:
            con.exec_driver_sql(f"SET LOCAL app.tenant_id = '{tenant}'")
            con.exec_driver_sql(f"SET LOCAL app.principal_id = '{row.human_subject_id}'")
            con.exec_driver_sql(f"SET LOCAL app.correlation_id = '{uuid.uuid4()}'")
            con.exec_driver_sql("SET LOCAL ROLE metaplatform_artifact_content_writer")
            wrong_digest_input = dict(input_payload)
            wrong_digest_input["idempotency_key"] = "transition-wrong-digest"
            wrong_digest_input["command_digest"] = "e" * 64
            with pytest.raises(sa.exc.DBAPIError, match="lifecycle command digest mismatch"):
                con.execute(sa.text(
                    "SELECT public.runtime_transition_artifact_content(:selector, 1, 'RETAINED', CAST(:input AS jsonb), :command)"
                ), {"selector": digest, "input": json.dumps(wrong_digest_input), "command": "e" * 64}).scalar_one()
        with writer.begin() as con:
            con.exec_driver_sql(f"SET LOCAL app.tenant_id = '{tenant}'")
            con.exec_driver_sql(f"SET LOCAL app.principal_id = '{row.human_subject_id}'")
            con.exec_driver_sql(f"SET LOCAL app.correlation_id = '{uuid.uuid4()}'")
            con.exec_driver_sql("SET LOCAL ROLE metaplatform_artifact_content_writer")
            unknown_field_input = dict(input_payload)
            unknown_field_input["idempotency_key"] = "transition-unknown-field"
            unknown_field_input["unexpected"] = "reject-me"
            with pytest.raises(sa.exc.DBAPIError, match="unknown lifecycle command field"):
                con.execute(sa.text(
                    "SELECT public.runtime_transition_artifact_content(:selector, 1, 'RETAINED', CAST(:input AS jsonb), :command)"
                ), {"selector": digest, "input": json.dumps(unknown_field_input), "command": command_digest}).scalar_one()
        with database.begin() as con:
            con.exec_driver_sql(f"SET LOCAL app.tenant_id = '{tenant}'")
            con.execute(sa.text(
                "UPDATE artifact_content_lifecycle_state SET retention_until=timezone('utc', now()) - interval '1 second' "
                "WHERE tenant_id=:tenant AND binding_digest=:digest"
            ), {"tenant": tenant, "digest": digest})
        with writer.begin() as con:
            con.exec_driver_sql(f"SET LOCAL app.tenant_id = '{tenant}'")
            con.exec_driver_sql(f"SET LOCAL app.principal_id = '{row.human_subject_id}'")
            con.exec_driver_sql(f"SET LOCAL app.correlation_id = '{uuid.uuid4()}'")
            con.exec_driver_sql("SET LOCAL ROLE metaplatform_artifact_content_writer")
            expired_input = dict(input_payload)
            expired_input["idempotency_key"] = "transition-expired-sealed"
            with pytest.raises(sa.exc.DBAPIError, match="lifecycle CAS or retention constraint failed"):
                con.execute(sa.text(
                    "SELECT public.runtime_transition_artifact_content(:selector, 1, 'RETAINED', CAST(:input AS jsonb), :command)"
                ), {"selector": digest, "input": json.dumps(expired_input), "command": command_digest}).scalar_one()
        with database.begin() as con:
            con.exec_driver_sql(f"SET LOCAL app.tenant_id = '{tenant}'")
            con.execute(sa.text(
                "UPDATE artifact_content_lifecycle_state SET retention_until=timezone('utc', now()) + interval '10 minutes' "
                "WHERE tenant_id=:tenant AND binding_digest=:digest"
            ), {"tenant": tenant, "digest": digest})
        with writer.begin() as con:
            con.exec_driver_sql(f"SET LOCAL app.tenant_id = '{tenant}'")
            con.exec_driver_sql(f"SET LOCAL app.principal_id = '{row.human_subject_id}'")
            con.exec_driver_sql(f"SET LOCAL app.correlation_id = '{uuid.uuid4()}'")
            con.exec_driver_sql("SET LOCAL ROLE metaplatform_artifact_content_writer")
            result = con.execute(sa.text(
                "SELECT public.runtime_transition_artifact_content(:selector, 1, 'RETAINED', CAST(:input AS jsonb), :command)"
            ), {"selector": digest, "input": json.dumps(input_payload), "command": command_digest}).scalar_one()
            assert result["state"] == "RETAINED"
            assert result["version"] == 2
        with writer.begin() as con:
            con.exec_driver_sql(f"SET LOCAL app.tenant_id = '{tenant}'")
            con.exec_driver_sql(f"SET LOCAL app.principal_id = '{row.human_subject_id}'")
            con.exec_driver_sql(f"SET LOCAL app.correlation_id = '{uuid.uuid4()}'")
            con.exec_driver_sql("SET LOCAL ROLE metaplatform_artifact_content_writer")
            retry = con.execute(sa.text(
                "SELECT public.runtime_transition_artifact_content(:selector, 1, 'RETAINED', CAST(:input AS jsonb), :command)"
            ), {"selector": digest, "input": json.dumps(input_payload), "command": command_digest}).scalar_one()
            assert retry == result
        with writer.begin() as con:
            con.exec_driver_sql(f"SET LOCAL app.tenant_id = '{tenant}'")
            con.exec_driver_sql(f"SET LOCAL app.principal_id = '{row.human_subject_id}'")
            con.exec_driver_sql(f"SET LOCAL app.correlation_id = '{uuid.uuid4()}'")
            con.exec_driver_sql("SET LOCAL ROLE metaplatform_artifact_content_writer")
            bad_host_input = dict(input_payload)
            bad_host_input["idempotency_key"] = "transition-wrong-host"
            bad_host_input["host_session_id"] = str(uuid.uuid5(uuid.UUID(tenant), "other-host"))
            bad_host_command = dict(command_payload)
            bad_host_command["expected_state_version"] = 2
            bad_host_command["host_session_id"] = bad_host_input["host_session_id"]
            bad_host_input["command_digest"] = digest_for(bad_host_command)
            with pytest.raises(sa.exc.DBAPIError, match="lifecycle binding context mismatch|current HostSession"):
                con.execute(sa.text(
                    "SELECT public.runtime_transition_artifact_content(:selector, 2, 'RETAINED', CAST(:input AS jsonb), :command)"
                ), {"selector": digest, "input": json.dumps(bad_host_input), "command": bad_host_input["command_digest"]}).scalar_one()
        retained_command = dict(command_payload)
        retained_command["expected_state_version"] = 2
        retained_digest = digest_for(retained_command)
        with database.begin() as con:
            con.exec_driver_sql(f"SET LOCAL app.tenant_id = '{tenant}'")
            con.exec_driver_sql("SET LOCAL session_replication_role = replica")
            con.execute(sa.text(
                "UPDATE host_sessions SET state='REVOKED', revoked_at=clock_timestamp() "
                "WHERE tenant_id=:tenant AND id=:host"
            ), {"tenant": tenant, "host": row.host_session_id})
        with writer.begin() as con:
            con.exec_driver_sql(f"SET LOCAL app.tenant_id = '{tenant}'")
            con.exec_driver_sql(f"SET LOCAL app.principal_id = '{row.human_subject_id}'")
            con.exec_driver_sql(f"SET LOCAL app.correlation_id = '{uuid.uuid4()}'")
            con.exec_driver_sql("SET LOCAL ROLE metaplatform_artifact_content_writer")
            revoked_input = dict(input_payload)
            revoked_input["idempotency_key"] = "transition-revoked-host"
            revoked_input["command_digest"] = retained_digest
            with pytest.raises(sa.exc.DBAPIError, match="current HostSession"):
                con.execute(sa.text(
                    "SELECT public.runtime_transition_artifact_content(:selector, 2, 'RETAINED', CAST(:input AS jsonb), :command)"
                ), {"selector": digest, "input": json.dumps(revoked_input), "command": retained_digest}).scalar_one()
        with database.begin() as con:
            con.exec_driver_sql(f"SET LOCAL app.tenant_id = '{tenant}'")
            con.exec_driver_sql("SET LOCAL session_replication_role = replica")
            con.execute(sa.text(
                "UPDATE host_sessions SET state='ACTIVE', revoked_at=NULL, opened_at=clock_timestamp() - interval '2 seconds', "
                "expires_at=clock_timestamp() - interval '1 second' "
                "WHERE tenant_id=:tenant AND id=:host"
            ), {"tenant": tenant, "host": row.host_session_id})
        with writer.begin() as con:
            con.exec_driver_sql(f"SET LOCAL app.tenant_id = '{tenant}'")
            con.exec_driver_sql(f"SET LOCAL app.principal_id = '{row.human_subject_id}'")
            con.exec_driver_sql(f"SET LOCAL app.correlation_id = '{uuid.uuid4()}'")
            con.exec_driver_sql("SET LOCAL ROLE metaplatform_artifact_content_writer")
            expired_host_input = dict(input_payload)
            expired_host_input["idempotency_key"] = "transition-expired-host"
            expired_host_input["command_digest"] = retained_digest
            with pytest.raises(sa.exc.DBAPIError, match="current HostSession"):
                con.execute(sa.text(
                    "SELECT public.runtime_transition_artifact_content(:selector, 2, 'RETAINED', CAST(:input AS jsonb), :command)"
                ), {"selector": digest, "input": json.dumps(expired_host_input), "command": retained_digest}).scalar_one()
        with database.begin() as con:
            con.exec_driver_sql(f"SET LOCAL app.tenant_id = '{tenant}'")
            con.exec_driver_sql("SET LOCAL session_replication_role = replica")
            con.execute(sa.text(
                "UPDATE host_sessions SET state='ACTIVE', opened_at=clock_timestamp(), "
                "expires_at=clock_timestamp() + interval '10 minutes' "
                "WHERE tenant_id=:tenant AND id=:host"
            ), {"tenant": tenant, "host": row.host_session_id})
        with writer.begin() as con:
            con.exec_driver_sql(f"SET LOCAL app.tenant_id = '{tenant}'")
            con.exec_driver_sql(f"SET LOCAL app.principal_id = '{row.human_subject_id}'")
            con.exec_driver_sql(f"SET LOCAL app.correlation_id = '{uuid.uuid4()}'")
            con.exec_driver_sql("SET LOCAL ROLE metaplatform_artifact_content_writer")
            withdrawn_input = dict(input_payload)
            withdrawn_input["idempotency_key"] = "transition-withdraw-once"
            withdrawn_command = dict(retained_command)
            withdrawn_command["event_type"] = "WITHDRAWN"
            withdrawn_command["expected_state_version"] = 2
            withdrawn_digest = digest_for(withdrawn_command)
            withdrawn_input["command_digest"] = withdrawn_digest
            withdrawn_result = con.execute(sa.text(
                "SELECT public.runtime_transition_artifact_content(:selector, 2, 'WITHDRAWN', CAST(:input AS jsonb), :command)"
            ), {"selector": digest, "input": json.dumps(withdrawn_input), "command": withdrawn_digest}).scalar_one()
            assert withdrawn_result["state"] == "WITHDRAWN"
            assert withdrawn_result["version"] == 3
            withdrawn_retry = con.execute(sa.text(
                "SELECT public.runtime_transition_artifact_content(:selector, 2, 'WITHDRAWN', CAST(:input AS jsonb), :command)"
            ), {"selector": digest, "input": json.dumps(withdrawn_input), "command": withdrawn_digest}).scalar_one()
            assert withdrawn_retry == withdrawn_result
        with writer.begin() as con:
            con.exec_driver_sql(f"SET LOCAL app.tenant_id = '{tenant}'")
            con.exec_driver_sql(f"SET LOCAL app.principal_id = '{row.human_subject_id}'")
            con.exec_driver_sql(f"SET LOCAL app.correlation_id = '{uuid.uuid4()}'")
            con.exec_driver_sql("SET LOCAL ROLE metaplatform_artifact_content_writer")
            with pytest.raises(sa.exc.DBAPIError, match="ARTIFACT_NOT_AVAILABLE"):
                con.execute(sa.text(
                    "SELECT public.runtime_get_artifact_content_binding(:selector, 'PRIMARY')"
                ), {"selector": digest}).scalar_one()
        terminal_conflict_input = dict(withdrawn_input)
        terminal_conflict_input["idempotency_key"] = "transition-withdraw-again"
        terminal_conflict_command = dict(withdrawn_command)
        terminal_conflict_command["expected_state_version"] = 3
        terminal_conflict_digest = digest_for(terminal_conflict_command)
        terminal_conflict_input["command_digest"] = terminal_conflict_digest
        with writer.begin() as con:
            con.exec_driver_sql(f"SET LOCAL app.tenant_id = '{tenant}'")
            con.exec_driver_sql(f"SET LOCAL app.principal_id = '{row.human_subject_id}'")
            con.exec_driver_sql(f"SET LOCAL app.correlation_id = '{uuid.uuid4()}'")
            con.exec_driver_sql("SET LOCAL ROLE metaplatform_artifact_content_writer")
            with pytest.raises(sa.exc.DBAPIError, match="lifecycle CAS or retention constraint failed"):
                con.execute(sa.text(
                    "SELECT public.runtime_transition_artifact_content(:selector, 3, 'WITHDRAWN', CAST(:input AS jsonb), :command)"
                ), {"selector": digest, "input": json.dumps(terminal_conflict_input), "command": terminal_conflict_digest}).scalar_one()
        with database.connect() as con:
            assert con.execute(sa.text(
                "SELECT count(*) FROM artifact_content_lifecycle_events "
                "WHERE tenant_id=:tenant AND binding_digest=:digest AND event_type IN ('RETAINED', 'WITHDRAWN')"
            ), {"tenant": tenant, "digest": digest}).scalar_one() == 2
            assert con.execute(sa.text(
                "SELECT version, read_state, retention_until, legal_hold FROM artifact_content_lifecycle_state "
                "WHERE tenant_id=:tenant AND binding_digest=:digest"
            ), {"tenant": tenant, "digest": digest}).one().read_state == "WITHDRAWN"
    finally:
        writer.dispose()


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
