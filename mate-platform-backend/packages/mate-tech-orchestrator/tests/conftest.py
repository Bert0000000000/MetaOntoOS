from __future__ import annotations

import hmac
import json
import os
import sys
from collections.abc import Iterator
from contextlib import contextmanager
from datetime import UTC, datetime, timedelta
from pathlib import Path
from uuid import UUID, uuid4

import pytest
import sqlalchemy as sa
from alembic.config import Config
from sqlalchemy import Engine, create_engine
from sqlalchemy.engine import Connection, make_url

from alembic import command

BACKEND_ROOT = Path(__file__).resolve().parents[3]
PROJECT_ROOT = BACKEND_ROOT.parent
ORCHESTRATOR_SRC = BACKEND_ROOT / "packages" / "mate-tech-orchestrator" / "src"
PLATFORM_SRC = BACKEND_ROOT / "packages" / "mate-platform" / "src"
KERNEL_SRC = BACKEND_ROOT / "packages" / "mate-kernel" / "src"
for source_root in (ORCHESTRATOR_SRC, PLATFORM_SRC, KERNEL_SRC):
    sys.path.insert(0, str(source_root))


TENANT_A = UUID("10000000-0000-0000-0000-000000000001")
HUMAN_A = UUID("10000000-0000-0000-0000-000000000002")
EMPLOYEE_A = UUID("10000000-0000-0000-0000-000000000003")
TENANT_B = UUID("20000000-0000-0000-0000-000000000001")
HUMAN_B = UUID("20000000-0000-0000-0000-000000000002")
EMPLOYEE_B = UUID("20000000-0000-0000-0000-000000000003")
DISABLED_HUMAN_A = UUID("10000000-0000-0000-0000-000000000004")
HUMAN_A_ALT = UUID("10000000-0000-0000-0000-000000000005")
EMPLOYEE_A_ALT = UUID("10000000-0000-0000-0000-000000000006")
HUMAN_A_ALT_2 = UUID("10000000-0000-0000-0000-000000000007")
EMPLOYEE_A_ALT_2 = UUID("10000000-0000-0000-0000-000000000008")
AUTH_ISSUER = "https://auth.metaplatform.test"
AUTH_AUDIENCE = "metaplatform-runtime"
AUTH_KEY = b"runtime-task-2-verification-key!!"
DIGESTS = {
    "authorization": "1" * 64,
    "assignment": "2" * 64,
    "ontology": "3" * 64,
    "model": "4" * 64,
    "knowledge": "5" * 64,
    "memory": "6" * 64,
    "catalog": "7" * 64,
    "configuration": "8" * 64,
    "package": "9" * 64,
    "approval": "a" * 64,
}


def _alembic_config(database_url: str) -> Config:
    config = Config(str(BACKEND_ROOT / "alembic.ini"))
    config.set_main_option("script_location", str(BACKEND_ROOT / "alembic"))
    config.set_main_option("sqlalchemy.url", database_url.replace("%", "%%"))
    config.set_main_option("path_separator", "os")
    return config


def _provision_roles(engine: Engine) -> None:
    with engine.connect().execution_options(isolation_level="AUTOCOMMIT") as connection:
        connection.exec_driver_sql(
            """
            DO $$
            BEGIN
                IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'metaplatform_control_plane_app') THEN
                    CREATE ROLE metaplatform_control_plane_app
                        NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS;
                END IF;
                IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'metaplatform_runtime_app') THEN
                    CREATE ROLE metaplatform_runtime_app
                        NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS;
                END IF;
                IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'metaplatform_runtime_executor') THEN
                    CREATE ROLE metaplatform_runtime_executor
                        NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS;
                END IF;
                IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'metaplatform_runtime_maintenance') THEN
                    CREATE ROLE metaplatform_runtime_maintenance
                        NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS;
                END IF;
                IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'metaplatform_control_plane_app') THEN
                    CREATE ROLE metaplatform_control_plane_app
                        NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS;
                END IF;
                IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'metaplatform_artifact_content_owner') THEN
                    CREATE ROLE metaplatform_artifact_content_owner
                        NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS;
                END IF;
                IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'metaplatform_artifact_content_writer') THEN
                    CREATE ROLE metaplatform_artifact_content_writer
                        NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS;
                END IF;
                IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'metaplatform_artifact_policy_reader') THEN
                    CREATE ROLE metaplatform_artifact_policy_reader
                        NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS;
                END IF;
                IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'metaplatform_artifact_storage_worker') THEN
                    CREATE ROLE metaplatform_artifact_storage_worker
                        NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS;
                END IF;
                IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'metaplatform_control_approval_owner') THEN
                    CREATE ROLE metaplatform_control_approval_owner
                        NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS;
                END IF;
                IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'metaplatform_control_fence_owner') THEN
                    CREATE ROLE metaplatform_control_fence_owner
                        NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS;
                END IF;
                IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'metaplatform_control_plane_storage') THEN
                    CREATE ROLE metaplatform_control_plane_storage
                        NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS;
                END IF;
                IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'metaplatform_control_database_executor') THEN
                    CREATE ROLE metaplatform_control_database_executor
                        NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS;
                END IF;
                IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'metaplatform_policy_attestor') THEN
                    CREATE ROLE metaplatform_policy_attestor
                        NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS;
                END IF;
                IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'metaplatform_order_insight_app') THEN
                    CREATE ROLE metaplatform_order_insight_app
                        NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS;
                END IF;
            END;
            $$;
            """
        )


@contextmanager
def authority_login_connection(
    admin_engine: Engine,
    database_url: str,
    *,
    authority_role: str,
    login_name: str,
) -> Iterator[Connection]:
    allowed_roles = {
        "metaplatform_runtime_app",
        "metaplatform_runtime_executor",
        "metaplatform_runtime_maintenance",
    }
    if authority_role not in allowed_roles:
        raise ValueError("unsupported test authority role")
    if not login_name.replace("_", "").isalnum():
        raise ValueError("test login name must be alphanumeric")
    password = f"task2-{uuid4().hex}"
    with admin_engine.connect().execution_options(
        isolation_level="AUTOCOMMIT"
    ) as connection:
        connection.exec_driver_sql(
            f"CREATE ROLE \"{login_name}\" LOGIN PASSWORD '{password}' "
            "NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT "
            "NOREPLICATION NOBYPASSRLS"
        )
        connection.exec_driver_sql(f'GRANT "{authority_role}" TO "{login_name}"')
    login_url = make_url(database_url).set(username=login_name, password=password)
    login_engine = create_engine(login_url)
    try:
        with login_engine.begin() as connection:
            yield connection
    finally:
        login_engine.dispose()
        with admin_engine.connect().execution_options(
            isolation_level="AUTOCOMMIT"
        ) as connection:
            connection.exec_driver_sql(f'DROP ROLE IF EXISTS "{login_name}"')


def _seed_foundation(engine: Engine) -> None:
    with engine.begin() as connection:
        connection.execute(
            sa.text(
                """
                INSERT INTO platform_tenants (tenant_id, tenant_code, tenant_name)
                VALUES
                    (:tenant_a, 'runtime-task2-a', 'Runtime Task 2 A'),
                    (:tenant_b, 'runtime-task2-b', 'Runtime Task 2 B')
                ON CONFLICT (tenant_id) DO NOTHING
                """
            ),
            {"tenant_a": TENANT_A, "tenant_b": TENANT_B},
        )
        connection.execute(
            sa.text(
                """
                INSERT INTO platform_subjects
                    (subject_id, tenant_id, subject_type, subject_locator, is_enabled)
                VALUES
                    (:human_a, :tenant_a, 'human', 'runtime-human-a', true),
                    (:employee_a, :tenant_a, 'employee', 'runtime-employee-a', true),
                    (:disabled_human_a, :tenant_a, 'human', 'runtime-disabled-human-a', false),
                    (:human_a_alt, :tenant_a, 'human', 'runtime-human-a-alt', true),
                    (:employee_a_alt, :tenant_a, 'employee', 'runtime-employee-a-alt', true),
                    (:human_a_alt_2, :tenant_a, 'human', 'runtime-human-a-alt-2', true),
                    (:employee_a_alt_2, :tenant_a, 'employee', 'runtime-employee-a-alt-2', true),
                    (:human_b, :tenant_b, 'human', 'runtime-human-b', true),
                    (:employee_b, :tenant_b, 'employee', 'runtime-employee-b', true)
                ON CONFLICT (subject_id) DO UPDATE SET is_enabled = EXCLUDED.is_enabled
                """
            ),
            {
                "tenant_a": TENANT_A,
                "human_a": HUMAN_A,
                "employee_a": EMPLOYEE_A,
                "disabled_human_a": DISABLED_HUMAN_A,
                "human_a_alt": HUMAN_A_ALT,
                "employee_a_alt": EMPLOYEE_A_ALT,
                "human_a_alt_2": HUMAN_A_ALT_2,
                "employee_a_alt_2": EMPLOYEE_A_ALT_2,
                "tenant_b": TENANT_B,
                "human_b": HUMAN_B,
                "employee_b": EMPLOYEE_B,
            },
        )
        for tenant_id in (TENANT_A, TENANT_B):
            for policy_key, value in (
                ("runtime.authorization", 11),
                ("runtime.relationship", 12),
                ("runtime.revocation", 13),
            ):
                connection.execute(
                    sa.text(
                        """
                        INSERT INTO policy_watermarks (tenant_id, policy_key, watermark_value)
                        VALUES (:tenant_id, :policy_key, :watermark_value)
                        ON CONFLICT (tenant_id, policy_key)
                        DO UPDATE SET watermark_value = EXCLUDED.watermark_value
                        """
                    ),
                    {
                        "tenant_id": tenant_id,
                        "policy_key": policy_key,
                        "watermark_value": value,
                    },
                )


@pytest.fixture(scope="session")
def database_url() -> str:
    value = os.environ.get("METAPLATFORM_TEST_DATABASE_URL")
    if not value:
        pytest.skip("set METAPLATFORM_TEST_DATABASE_URL for live PostgreSQL acceptance")
    parsed = make_url(value)
    if not parsed.database or not parsed.database.startswith(
        "metaplatform_runtime_task2_"
    ):
        pytest.fail(
            "METAPLATFORM_TEST_DATABASE_URL must name a disposable "
            "metaplatform_runtime_task2_* database"
        )
    return value


@pytest.fixture(scope="session")
def live_engine(database_url: str) -> Engine:
    engine = create_engine(database_url, pool_size=8, max_overflow=4)
    config = _alembic_config(database_url)
    _provision_roles(engine)
    command.upgrade(config, "head")
    _seed_foundation(engine)
    try:
        yield engine
    finally:
        engine.dispose()


def assertion_signature(
    *,
    tenant_id: UUID,
    human_id: UUID,
    employee_id: UUID,
    correlation_id: UUID,
    authorization_digest: str = DIGESTS["authorization"],
    policy_watermark: str = "11",
    relationship_watermark: str = "12",
    revocation_watermark: str = "13",
) -> bytes:
    message = json.dumps(
        {
            "audience": AUTH_AUDIENCE,
            "authorization_digest": authorization_digest,
            "correlation_id": str(correlation_id),
            "employee_id": str(employee_id),
            "human_id": str(human_id),
            "issuer": AUTH_ISSUER,
            "policy_watermark": policy_watermark,
            "relationship_watermark": relationship_watermark,
            "revocation_watermark": revocation_watermark,
            "tenant_id": str(tenant_id),
        },
        sort_keys=True,
        separators=(",", ":"),
    ).encode("utf-8")
    return hmac.digest(AUTH_KEY, message, "sha256")


def runtime_assertion(
    *,
    tenant_id: UUID = TENANT_A,
    human_id: UUID = HUMAN_A,
    employee_id: UUID = EMPLOYEE_A,
    correlation_id: UUID | None = None,
    authorization_digest: str = DIGESTS["authorization"],
    policy_watermark: str = "11",
    relationship_watermark: str = "12",
    revocation_watermark: str = "13",
) -> object:
    from mate_tech_orchestrator.repositories.sql_store import (
        RuntimeAuthenticationAssertion,
    )

    correlation_id = correlation_id or uuid4()
    return RuntimeAuthenticationAssertion(
        issuer=AUTH_ISSUER,
        audience=AUTH_AUDIENCE,
        tenant_id=tenant_id,
        human_id=human_id,
        employee_id=employee_id,
        correlation_id=correlation_id,
        authorization_digest=authorization_digest,
        policy_watermark=policy_watermark,
        relationship_watermark=relationship_watermark,
        revocation_watermark=revocation_watermark,
        signature=assertion_signature(
            tenant_id=tenant_id,
            human_id=human_id,
            employee_id=employee_id,
            correlation_id=correlation_id,
            authorization_digest=authorization_digest,
            policy_watermark=policy_watermark,
            relationship_watermark=relationship_watermark,
            revocation_watermark=revocation_watermark,
        ),
    )


def verified_principal(connection: sa.Connection, **overrides: object) -> object:
    from mate_tech_orchestrator.repositories.sql_store import (
        RuntimeAuthenticationAssertionValidator,
        RuntimePrincipalVerifier,
    )

    validator = RuntimeAuthenticationAssertionValidator(
        trusted_issuer=AUTH_ISSUER,
        trusted_audience=AUTH_AUDIENCE,
        verification_key=AUTH_KEY,
    )
    return RuntimePrincipalVerifier(connection, validator).verify(
        runtime_assertion(**overrides)
    )


def set_runtime_context(connection: sa.Connection, principal: object) -> None:
    for setting, value in (
        ("app.tenant_id", principal.tenant_id),
        ("app.principal_id", principal.human_id),
        ("app.correlation_id", principal.correlation_id),
    ):
        connection.execute(
            sa.text("SELECT set_config(:setting, :value, true)"),
            {"setting": setting, "value": str(value)},
        )


def seed_control_plane_authority(
    connection: sa.Connection,
    *,
    principal: object,
    employee_instance_id: UUID,
    policy_digest: str = DIGESTS["model"],
) -> dict[str, object]:
    from mate_kernel.artifact.contracts import canonical_content_digest
    from mate_kernel.control_plane.contracts import (
        BootstrapSubject,
        BoundUserContextProjection,
        EffectiveContext,
    )

    projection_expires_at = datetime.now(UTC) + timedelta(days=1)
    projection = BoundUserContextProjection.issue(
        BootstrapSubject(
            tenant_id=str(principal.tenant_id),
            human_id=str(principal.human_id),
            host_instance_id=f"runtime-test-{uuid4().hex}",
            audience="codex",
            policy_watermark=principal.policy_watermark,
        ),
        EffectiveContext(display_name="Runtime test human"),
        projection_expires_at,
        relationship_watermark=principal.relationship_watermark,
        config_watermark="config-1",
        revocation_watermark=principal.revocation_watermark,
    )
    relationship_id = uuid4()
    relationship_payload = {
        "human_subject_id": str(principal.human_id),
        "employee_subject_id": str(principal.employee_id),
        "authorization_digest": principal.authorization_digest,
        "policy_watermark": principal.policy_watermark,
        "relationship_watermark": principal.relationship_watermark,
        "revocation_watermark": principal.revocation_watermark,
        "user_context_projection_digest": projection.digest,
        "expires_at": projection_expires_at.isoformat(),
    }
    relationship_digest = canonical_content_digest(
        "control-plane-relationship", "1.0", relationship_payload
    )
    grant_id = uuid4()
    grant_payload = {
        **relationship_payload,
        "relationship_fact_digest": relationship_digest,
        "granted_scopes": ["orders.read", "orders.write"],
    }
    grant_digest = canonical_content_digest(
        "control-plane-delegation-grant", "1.0", grant_payload
    )
    policy_id = uuid4()
    policy_payload = {
        **relationship_payload,
        "employee_instance_id": str(employee_instance_id),
        "relationship_fact_digest": relationship_digest,
        "allowed_scopes": ["orders.read", "reports.create"],
        "executor_outcome_issuer": AUTH_ISSUER,
        "executor_outcome_audience": AUTH_AUDIENCE,
    }
    for setting, value in (
        ("app.tenant_id", principal.tenant_id),
        ("app.principal_id", principal.human_id),
        ("app.correlation_id", principal.correlation_id),
    ):
        connection.execute(
            sa.text("SELECT set_config(:setting, :value, true)"),
            {"setting": setting, "value": str(value)},
        )
    # The 0003b deployment hardening intentionally denies direct INSERT to the
    # application role for all control-plane resource tables.  Seed fixtures
    # therefore run as the database-owner bootstrap connection; application
    # role privilege and RLS behavior remain covered by the dedicated negative
    # tests that open constrained login sessions.
    common = {
        "tenant_id": principal.tenant_id,
        "actor": principal.human_id,
    }
    connection.execute(
        sa.text(
            "INSERT INTO relationship_tuples "
            "(tenant_id, id, resource_id, version, status, created_by, updated_by, digest, "
            "idempotency_operation, idempotency_key, natural_key, payload, tuple_key) VALUES "
            "(:tenant_id, :id, :id, 1, 'PUBLISHED', :actor, :actor, :digest, 'publish', "
            ":key, :key, CAST(:payload AS jsonb), :key)"
        ),
        {
            **common,
            "id": relationship_id,
            "digest": relationship_digest,
            "key": f"runtime-relationship-{relationship_id}",
            "payload": json.dumps(relationship_payload),
        },
    )
    connection.execute(
        sa.text(
            "INSERT INTO delegation_grants "
            "(tenant_id, id, resource_id, version, status, created_by, updated_by, digest, "
            "idempotency_operation, idempotency_key, natural_key, payload, grant_key) VALUES "
            "(:tenant_id, :id, :id, 1, 'PUBLISHED', :actor, :actor, :digest, 'publish', "
            ":key, :key, CAST(:payload AS jsonb), :key)"
        ),
        {
            **common,
            "id": grant_id,
            "digest": grant_digest,
            "key": f"runtime-grant-{grant_id}",
            "payload": json.dumps(grant_payload),
        },
    )
    connection.execute(
        sa.text(
            "INSERT INTO policy_versions "
            "(tenant_id, id, resource_id, version, status, created_by, updated_by, digest, "
            "idempotency_operation, idempotency_key, natural_key, payload, resource_kind, policy_key) VALUES "
            "(:tenant_id, :id, :id, 1, 'PUBLISHED', :actor, :actor, :digest, 'publish', "
            ":key, :key, CAST(:payload AS jsonb), 'PolicyDefinition', :key)"
        ),
        {
            **common,
            "id": policy_id,
            "digest": policy_digest,
            "key": f"runtime-policy-{policy_id}",
            "payload": json.dumps(policy_payload),
        },
    )
    return {
        "projection": projection,
        "delegation_grant_id": grant_id,
        "delegation_grant_digest": grant_digest,
        "relationship_fact_id": relationship_id,
        "relationship_fact_digest": relationship_digest,
        "policy_fact_id": policy_id,
        "policy_fact_digest": policy_digest,
    }


@pytest.fixture
def now() -> datetime:
    return datetime.now(UTC).replace(microsecond=0)


@pytest.fixture(scope="session")
def employee_authority(live_engine: Engine) -> dict[str, object]:
    from mate_platform.employee_control.repository import EmployeeControlRepository
    from mate_platform.employee_control.service import EmployeeControlService

    with live_engine.begin() as connection:
        principal = verified_principal(connection)
        employees = EmployeeControlService(EmployeeControlRepository(connection))
        suffix = uuid4().hex
        definition = employees.create_definition(
            definition_key=f"employee-{suffix}",
            name="Runtime test employee",
            idempotency_key=f"definition-{suffix}",
            principal=principal,
        )
        package = employees.register_package(
            employee_definition_id=definition.id,
            package_key=f"package-{suffix}",
            digest=DIGESTS["package"],
            manifest_digest="d" * 64,
            signature_ref="oci://registry.test/runtime-employee@sha256:"
            + DIGESTS["package"],
            sbom_digest="e" * 64,
            license_id="Apache-2.0",
            idempotency_key=f"package-{suffix}",
            principal=principal,
        )
        draft = employees.create_version(
            definition_id=definition.id,
            version_number=1,
            capabilities=frozenset({"orders.read", "orders.write", "reports.create"}),
            package_digest=DIGESTS["package"],
            model_policy_digest=DIGESTS["model"],
            knowledge_policy_digest=DIGESTS["knowledge"],
            memory_policy_digest=DIGESTS["memory"],
            capability_catalog_digest=DIGESTS["catalog"],
            idempotency_key=f"version-{suffix}",
            principal=principal,
        )
        version = employees.publish(
            version_id=draft.id,
            expected_state_version=0,
            idempotency_key=f"publish-{suffix}",
            principal=principal,
        )
        instance = employees.create_instance(
            employee_id=str(EMPLOYEE_A),
            employee_subject_id=EMPLOYEE_A,
            employee_version_id=version.id,
            employee_version_digest=version.digest,
            idempotency_key=f"instance-{suffix}",
            principal=principal,
        )
        control_plane = seed_control_plane_authority(
            connection,
            principal=principal,
            employee_instance_id=instance.id,
        )
        assignment = employees.assign(
            assignment_key=f"assignment-{suffix}",
            employee_instance_id=instance.id,
            user_context_projection=control_plane["projection"],
            delegation_grant_id=control_plane["delegation_grant_id"],
            delegation_grant_digest=control_plane["delegation_grant_digest"],
            relationship_fact_id=control_plane["relationship_fact_id"],
            relationship_fact_digest=control_plane["relationship_fact_digest"],
            idempotency_key=f"assignment-{suffix}",
            principal=principal,
        )
        policy_binding = employees.bind_policy(
            binding_key=f"policy-binding-{suffix}",
            employee_instance_id=instance.id,
            assignment_id=assignment.id,
            assignment_digest=assignment.digest,
            policy_fact_id=control_plane["policy_fact_id"],
            policy_fact_digest=control_plane["policy_fact_digest"],
            idempotency_key=f"policy-binding-{suffix}",
            principal=principal,
        )

    return {
        "employee_suffix": suffix,
        "definition": definition,
        "package": package,
        "version": version,
        "instance": instance,
        "assignment": assignment,
        "policy_binding": policy_binding,
        "control_plane": control_plane,
    }


@pytest.fixture
def seeded_authority(
    live_engine: Engine,
    now: datetime,
    employee_authority: dict[str, object],
) -> dict[str, object]:
    from mate_tech_orchestrator.runtime.repository import RuntimeRepository
    from mate_tech_orchestrator.runtime.service import RuntimeService

    definition = employee_authority["definition"]
    package = employee_authority["package"]
    version = employee_authority["version"]
    instance = employee_authority["instance"]
    assignment = employee_authority["assignment"]
    policy_binding = employee_authority["policy_binding"]
    with live_engine.begin() as connection:
        principal = verified_principal(connection)
        suffix = uuid4().hex
        runtime = RuntimeService(RuntimeRepository(connection), principal=principal)
        session = runtime.create_business_session(
            session_key=f"session-{suffix}",
            user_context_projection_digest=employee_authority["control_plane"][
                "projection"
            ].digest,
            idempotency_key=f"session-{suffix}",
            principal=principal,
        )
        item = runtime.create_work_item(
            business_session_id=session.id,
            work_item_key=f"work-{suffix}",
            assigned_employee_instance_id=instance.id,
            scopes=frozenset({"orders.read", "orders.write", "reports.create"}),
            budget=100,
            deadline=now + timedelta(hours=2),
            idempotency_key=f"work-{suffix}",
            principal=principal,
        )
        run = runtime.create_run(
            run_key=f"run-{suffix}",
            business_session_id=session.id,
            work_item_id=item.id,
            employee_instance_id=instance.id,
            employee_version_id=version.id,
            employee_version_digest=version.digest,
            assignment_id=assignment.id,
            assignment_digest=assignment.digest,
            ontology_digest=DIGESTS["ontology"],
            model_policy_digest=DIGESTS["model"],
            knowledge_policy_digest=DIGESTS["knowledge"],
            memory_policy_digest=DIGESTS["memory"],
            capability_catalog_digest=DIGESTS["catalog"],
            configuration_digest=DIGESTS["configuration"],
            scopes=item.scopes,
            budget=item.budget,
            deadline=item.deadline,
            idempotency_key=f"run-{suffix}",
            principal=principal,
        )
        host = runtime.open_host_session(
            business_session_id=session.id,
            host="codex",
            host_version="2026.09",
            connector_instance_id=uuid4(),
            ttl=timedelta(hours=1),
            idempotency_key=f"host-{suffix}",
            principal=principal,
        )
        lease = runtime.acquire_lease(
            run_id=run.id,
            host_session_id=host.id,
            expected_epoch=0,
            ttl=timedelta(minutes=30),
        )
    return {
        "employee_suffix": employee_authority["employee_suffix"],
        "definition": definition,
        "package": package,
        "version": version,
        "instance": instance,
        "assignment": assignment,
        "policy_binding": policy_binding,
        "control_plane": employee_authority["control_plane"],
        "session": session,
        "item": item,
        "run": run,
        "host": host,
        "lease": lease,
        "now": now,
    }
