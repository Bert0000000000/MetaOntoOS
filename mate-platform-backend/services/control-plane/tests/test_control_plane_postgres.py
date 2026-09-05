"""Live PostgreSQL acceptance for Control Plane V1 storage.

The suite requires ``METAPLATFORM_TEST_DATABASE_URL`` to identify a disposable
database whose name starts with ``metaplatform_task2_``. It never falls back to
an ambient PostgreSQL instance.
"""

from __future__ import annotations

import hmac
import json
import os
import sys
from dataclasses import replace
from pathlib import Path
from uuid import UUID, uuid4

import pytest
import sqlalchemy as sa
from alembic.config import Config
from sqlalchemy import Engine, create_engine, inspect
from sqlalchemy.engine import make_url

from alembic import command

BACKEND_ROOT = Path(__file__).resolve().parents[3]
sys.path.insert(0, str(BACKEND_ROOT / "services" / "control-plane" / "src"))
sys.path.insert(0, str(BACKEND_ROOT / "packages" / "mate-kernel" / "src"))

from mate_control_plane.domain import control_plane as cp
from mate_kernel.control_plane import contracts as kernel_contracts

TENANT_A = UUID("00000000-0000-0000-0000-0000000000a1")
ACTOR_A = UUID("00000000-0000-0000-0000-0000000000a2")
EMPLOYEE_A = UUID("00000000-0000-0000-0000-0000000000a3")
ACTOR_A_ALT = UUID("00000000-0000-0000-0000-0000000000a4")
DISABLED_A = UUID("00000000-0000-0000-0000-0000000000a5")
TENANT_B = UUID("00000000-0000-0000-0000-0000000000b1")
ACTOR_B = UUID("00000000-0000-0000-0000-0000000000b2")
DISABLED_B = UUID("00000000-0000-0000-0000-0000000000b3")
AUTH_ISSUER = "https://auth.metaplatform.test"
AUTH_AUDIENCE = "metaplatform-control-plane"
AUTH_VERIFICATION_KEY = b"task-2-live-verification-key-32b"

ALL_TABLES = (
    "user_profiles",
    "user_preferences",
    "preference_candidates",
    "user_consents",
    "projection_revocations",
    "saved_views",
    "my_work_view_state",
    "identity_links",
    "organization_units",
    "positions_groups",
    "dynamic_roles",
    "permission_definitions",
    "permission_packages",
    "relationship_tuples",
    "policy_versions",
    "role_assignments",
    "sod_rules",
    "delegation_grants",
    "service_principals",
    "access_review_campaigns",
    "tenant_domains",
    "config_schemas",
    "tenant_configs",
    "config_releases",
    "feature_flags",
    "quotas",
    "dictionaries",
    "notification_channels",
    "notification_templates",
    "themes_locales",
    "retention_policies",
    "control_plane_outbox",
)

NATURAL_COLUMNS: dict[str, tuple[str, ...]] = {
    "user_profiles": ("subject_id", "profile_key"),
    "user_preferences": ("subject_id", "preference_key"),
    "preference_candidates": ("subject_id", "candidate_key"),
    "user_consents": ("subject_id", "consent_scope", "purpose", "term"),
    "projection_revocations": ("audience", "session_key", "revocation_scope"),
    "saved_views": ("owner_subject_id", "view_key"),
    "my_work_view_state": ("subject_id", "view_key"),
    "identity_links": ("subject_id", "identity_provider", "external_subject"),
    "organization_units": ("org_unit_code",),
    "positions_groups": ("resource_kind", "position_group_key"),
    "dynamic_roles": ("role_code",),
    "permission_definitions": ("permission_code",),
    "permission_packages": ("package_key",),
    "relationship_tuples": ("tuple_key",),
    "policy_versions": ("resource_kind", "policy_key"),
    "role_assignments": ("assignment_key",),
    "sod_rules": ("rule_key",),
    "delegation_grants": ("grant_key",),
    "service_principals": ("client_key",),
    "access_review_campaigns": ("campaign_key",),
    "tenant_domains": ("resource_kind", "domain_name"),
    "config_schemas": ("schema_key",),
    "tenant_configs": ("config_key",),
    "config_releases": ("release_key",),
    "feature_flags": ("flag_key",),
    "quotas": ("resource_kind", "quota_key"),
    "dictionaries": ("resource_kind", "dictionary_key"),
    "notification_channels": ("resource_kind", "channel_key"),
    "notification_templates": ("template_key",),
    "themes_locales": ("resource_kind", "theme_locale_key"),
    "retention_policies": ("policy_key",),
}

RESOURCE_KINDS = {
    "positions_groups": "Position",
    "policy_versions": "PolicyDefinition",
    "tenant_domains": "TenantDomain",
    "quotas": "Quota",
    "dictionaries": "Dictionary",
    "notification_channels": "NotificationChannel",
    "themes_locales": "Theme",
}


def _alembic_config(database_url: str) -> Config:
    config = Config(str(BACKEND_ROOT / "alembic.ini"))
    config.set_main_option("script_location", str(BACKEND_ROOT / "alembic"))
    config.set_main_option("sqlalchemy.url", database_url.replace("%", "%%"))
    config.set_main_option("path_separator", "os")
    return config


def _provision_runtime_role(engine: Engine) -> None:
    with engine.connect().execution_options(isolation_level="AUTOCOMMIT") as connection:
        connection.exec_driver_sql(
            """
            DO $$
            BEGIN
                IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'metaplatform_control_plane_app') THEN
                    CREATE ROLE metaplatform_control_plane_app
                        NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS;
                END IF;
            END;
            $$;
            """
        )


def _seed_foundation(engine: Engine) -> None:
    with engine.begin() as connection:
        connection.execute(
            sa.text(
                """
                INSERT INTO platform_tenants (tenant_id, tenant_code, tenant_name)
                VALUES (:tenant_a, 'task2-a', 'Task 2 A'), (:tenant_b, 'task2-b', 'Task 2 B')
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
                    (:actor_a, :tenant_a, 'human', 'task2-actor-a', true),
                    (:employee_a, :tenant_a, 'employee', 'task2-employee-a', true),
                    (:actor_a_alt, :tenant_a, 'human', 'task2-actor-a-alt', true),
                    (:disabled_a, :tenant_a, 'human', 'task2-disabled-a', false),
                    (:actor_b, :tenant_b, 'system', 'task2-actor-b', true),
                    (:disabled_b, :tenant_b, 'human', 'task2-disabled-b', false)
                ON CONFLICT (subject_id) DO NOTHING
                """
            ),
            {
                "actor_a": ACTOR_A,
                "employee_a": EMPLOYEE_A,
                "actor_a_alt": ACTOR_A_ALT,
                "disabled_a": DISABLED_A,
                "tenant_a": TENANT_A,
                "actor_b": ACTOR_B,
                "disabled_b": DISABLED_B,
                "tenant_b": TENANT_B,
            },
        )


@pytest.fixture(scope="module")
def live_engine() -> Engine:
    database_url = os.environ.get("METAPLATFORM_TEST_DATABASE_URL")
    if not database_url:
        pytest.skip(
            "live PostgreSQL prerequisite missing: set METAPLATFORM_TEST_DATABASE_URL "
            "to a disposable metaplatform_task2_* database"
        )
    parsed = make_url(database_url)
    if not parsed.database or not parsed.database.startswith("metaplatform_task2_"):
        pytest.fail("METAPLATFORM_TEST_DATABASE_URL must name a disposable metaplatform_task2_* database")

    engine = create_engine(database_url, pool_size=1, max_overflow=0)
    config = _alembic_config(database_url)
    _provision_runtime_role(engine)
    command.upgrade(config, "head")
    _seed_foundation(engine)
    try:
        yield engine
    finally:
        command.downgrade(config, "base")
        engine.dispose()


def _set_runtime_role(connection: sa.Connection) -> None:
    connection.exec_driver_sql("SET LOCAL ROLE metaplatform_control_plane_app")


def _assertion(
    *,
    tenant_id: UUID = TENANT_A,
    principal_id: UUID = ACTOR_A,
    correlation_id: UUID | None = None,
) -> object:
    correlation_id = correlation_id or uuid4()
    claims = {
        "audience": AUTH_AUDIENCE,
        "correlation_id": str(correlation_id),
        "issuer": AUTH_ISSUER,
        "principal_id": str(principal_id),
        "tenant_id": str(tenant_id),
    }
    signature = hmac.digest(
        AUTH_VERIFICATION_KEY,
        json.dumps(claims, sort_keys=True, separators=(",", ":")).encode("utf-8"),
        "sha256",
    )
    return cp.AuthenticationAssertion(
        issuer=AUTH_ISSUER,
        audience=AUTH_AUDIENCE,
        tenant_id=tenant_id,
        principal_id=principal_id,
        correlation_id=correlation_id,
        signature=signature,
    )


def _authenticated_verifier(connection: sa.Connection) -> object:
    return cp.PrincipalVerifier(
        connection,
        cp.AuthenticationAssertionValidator(
            trusted_issuer=AUTH_ISSUER,
            trusted_audience=AUTH_AUDIENCE,
            verification_key=AUTH_VERIFICATION_KEY,
        ),
    )


def _verify(
    connection: sa.Connection,
    *,
    tenant_id: UUID = TENANT_A,
    principal_id: UUID = ACTOR_A,
) -> object:
    return _authenticated_verifier(connection).verify(
        _assertion(tenant_id=tenant_id, principal_id=principal_id)
    )


def _ref(resource_type: str, resource_id: UUID) -> object:
    return kernel_contracts.ResourceRef(resource_type=resource_type, resource_id=resource_id)


def _natural_values(resource_type: str) -> dict[str, object]:
    values: dict[str, object] = {}
    unique = uuid4().hex
    for column in NATURAL_COLUMNS[resource_type]:
        if column in {"subject_id", "owner_subject_id"}:
            values[column] = ACTOR_A
        elif column == "resource_kind":
            values[column] = RESOURCE_KINDS[resource_type]
        else:
            values[column] = f"{resource_type}-{column}-{unique}"
    return values


def _raw_insert_resource(
    connection: sa.Connection,
    *,
    resource_type: str,
    tenant_id: UUID,
    row_actor: UUID,
) -> None:
    natural_values = _natural_values(resource_type)
    natural_columns = ", ".join(natural_values)
    natural_placeholders = ", ".join(f":{name}" for name in natural_values)
    connection.execute(
        sa.text(
            f"INSERT INTO {resource_type} "
            "(id, tenant_id, resource_id, version, status, created_by, updated_by, "
            "digest, natural_key, payload, idempotency_operation, idempotency_key, "
            f"{natural_columns}) VALUES "
            "(:id, :tenant_id, :resource_id, 1, 'DRAFT', :row_actor, :row_actor, "
            ":digest, :natural_key, CAST(:payload AS jsonb), 'create_draft', "
            f":idempotency_key, {natural_placeholders})"
        ),
        {
            "id": uuid4(),
            "tenant_id": tenant_id,
            "resource_id": uuid4(),
            "row_actor": row_actor,
            "digest": "a" * 64,
            "natural_key": f"context-{resource_type}-{uuid4().hex}",
            "payload": '{"schema_version":"1.0"}',
            "idempotency_key": f"context-{resource_type}-{uuid4().hex}",
            **natural_values,
        },
    )


def _create(
    connection: sa.Connection,
    *,
    resource_type: str,
    actor: object,
    idempotency_key: str,
) -> object:
    resource_id = uuid4()
    return cp.ControlPlaneRepository._for_persistence_owner(connection).create_draft(
        cp.DraftResource(
            resource=_ref(resource_type, resource_id),
            natural_values=_natural_values(resource_type),
            payload=cp.PAYLOAD_MODELS[resource_type](),
            idempotency_key=idempotency_key,
        ),
        actor,
    )


def test_live_migration_upgrade_and_bounded_downgrade_preserve_foundation(live_engine: Engine) -> None:
    """The real revision must downgrade to 0001 without dropping either foundation root."""
    database_url = os.environ["METAPLATFORM_TEST_DATABASE_URL"]
    config = _alembic_config(database_url)

    command.downgrade(config, "0001_platform_foundation")
    try:
        tables = set(inspect(live_engine).get_table_names())
        assert "platform_tenants" in tables
        assert "platform_subjects" in tables
        assert "dynamic_roles" not in tables
    finally:
        command.upgrade(config, "head")
        _seed_foundation(live_engine)


def test_live_insert_executes_the_audit_and_outbox_trigger_path(live_engine: Engine) -> None:
    """A real insert must append both foundation facts and the immutable reference row."""
    resource_id = uuid4()
    version_id = uuid4()
    with live_engine.begin() as connection:
        connection.execute(sa.text(f"SET LOCAL app.tenant_id = '{TENANT_A}'"))
        connection.execute(sa.text(f"SET LOCAL app.principal_id = '{ACTOR_A}'"))
        connection.execute(sa.text(f"SET LOCAL app.correlation_id = '{uuid4()}'"))
        connection.execute(
            sa.text(
                """
                INSERT INTO dynamic_roles
                    (id, tenant_id, resource_id, version, status, created_by, updated_by,
                     digest, natural_key, role_code, payload,
                     idempotency_operation, idempotency_key)
                VALUES
                    (:id, :tenant_id, :resource_id, 1, 'DRAFT', :actor, :actor,
                     :digest, :natural_key, :role_code, CAST(:payload AS jsonb),
                     'create_draft', :idempotency_key)
                """
            ),
            {
                "id": version_id,
                "tenant_id": TENANT_A,
                "resource_id": resource_id,
                "actor": ACTOR_A,
                "digest": "a" * 64,
                "natural_key": "trigger-role",
                "role_code": f"trigger-role-{uuid4().hex}",
                "payload": '{"display_name":"Trigger Role"}',
                "idempotency_key": f"trigger-{uuid4().hex}",
            },
        )
        audit_id, outbox_id, natural_key = connection.execute(
            sa.text(
                """
                SELECT audit_event_id, outbox_event_id, natural_key
                FROM control_plane_outbox
                WHERE tenant_id = :tenant_id AND resource_id = :resource_id
                """
            ),
            {"tenant_id": TENANT_A, "resource_id": resource_id},
        ).one()
        assert audit_id is not None
        assert outbox_id is not None
        assert natural_key.startswith("dynamic_roles:")


def test_live_every_resource_mapping_inserts_all_required_natural_values(live_engine: Engine) -> None:
    """Every repository mapping must execute against its real table and trigger constraints."""
    with live_engine.begin() as connection:
        _set_runtime_role(connection)
        actor = _verify(connection)
        for resource_type in NATURAL_COLUMNS:
            created = _create(
                connection,
                resource_type=resource_type,
                actor=actor,
                idempotency_key=f"mapping-{resource_type}-{uuid4().hex}",
            )
            assert created.status == "DRAFT"
            assert created.version == 1


def test_live_verified_actor_and_idempotency_replay_return_the_original_result(
    live_engine: Engine,
) -> None:
    """Only a verified subject writes, and retrying a trusted operation/key returns its first row."""
    resource_id = uuid4()
    idempotency_key = f"replay-{uuid4().hex}"
    with live_engine.begin() as connection:
        _set_runtime_role(connection)
        actor = _verify(connection)
        verifier = _authenticated_verifier(connection)
        for tenant_id, principal_id in (
            (TENANT_B, DISABLED_B),
            (TENANT_A, EMPLOYEE_A),
            (TENANT_A, ACTOR_B),
        ):
            with pytest.raises(cp.PrincipalVerificationError):
                verifier.verify(_assertion(tenant_id=tenant_id, principal_id=principal_id))

        repository = cp.ControlPlaneRepository._for_persistence_owner(connection)
        request = cp.DraftResource(
            resource=_ref("dynamic_roles", resource_id),
            natural_values={"role_code": f"replay-role-{uuid4().hex}"},
            payload=cp.DynamicRolePayload(display_name="Replay Role"),
            idempotency_key=idempotency_key,
        )
        original = repository.create_draft(request, actor)
        replay = repository.create_draft(request, actor)
        with pytest.raises(cp.IdempotencyConflict) as conflict:
            repository.create_draft(
                cp.DraftResource(
                    resource=_ref("tenant_configs", uuid4()),
                    natural_values={"config_key": f"other-{uuid4().hex}"},
                    payload=cp.TenantConfigPayload(display_name="Must not write"),
                    idempotency_key=idempotency_key,
                ),
                actor,
            )

        assert replay == original
        assert str(original.id) not in str(conflict.value)
        assert conflict.value.code == "IDEMPOTENCY_CONFLICT"
        assert connection.execute(sa.text(
            "SELECT count(*) FROM tenant_configs WHERE idempotency_operation='create_draft' "
            "AND idempotency_key=:key"), {"key":idempotency_key}).scalar_one() == 0
        assert connection.execute(sa.text(
            "SELECT count(*) FROM control_plane_outbox WHERE idempotency_operation='create_draft' "
            "AND idempotency_key=:key"), {"key":idempotency_key}).scalar_one() == 1
        assert connection.execute(
            sa.text(
                """
                SELECT count(*) FROM dynamic_roles
                WHERE tenant_id = :tenant_id
                  AND idempotency_operation = 'create_draft'
                  AND idempotency_key = :idempotency_key
                """
            ),
            {"tenant_id": TENANT_A, "idempotency_key": idempotency_key},
        ).scalar_one() == 1


def test_live_authentication_assertion_blocks_same_and_cross_tenant_impersonation(
    live_engine: Engine,
) -> None:
    """Changing an authenticated subject selection must fail before the platform lookup."""
    with live_engine.begin() as connection:
        _set_runtime_role(connection)
        verifier = _authenticated_verifier(connection)
        assertion = _assertion()
        actor = verifier.verify(assertion)
        assert (actor.tenant_id, actor.principal_id) == (TENANT_A, ACTOR_A)

        for forged in (
            replace(assertion, principal_id=ACTOR_A_ALT),
            replace(assertion, tenant_id=TENANT_B, principal_id=ACTOR_B),
        ):
            with pytest.raises(cp.AuthenticationAssertionError):
                verifier.verify(forged)


def test_live_repository_rejects_an_actor_disabled_after_verification(live_engine: Engine) -> None:
    """A previously issued principal cannot survive a later authoritative disablement."""
    with live_engine.begin() as connection:
        _set_runtime_role(connection)
        actor = _verify(connection)
    with live_engine.begin() as connection:
        connection.execute(
            sa.text("UPDATE platform_subjects SET is_enabled = false WHERE subject_id = :subject_id"),
            {"subject_id": ACTOR_A},
        )
    try:
        with live_engine.begin() as connection:
            _set_runtime_role(connection)
            with pytest.raises(cp.PrincipalVerificationError):
                cp.ControlPlaneRepository._for_persistence_owner(connection).impact(
                    _ref("dynamic_roles", uuid4()), actor
                )
            assert connection.execute(
                sa.text("SELECT current_setting('app.tenant_id', true)")
            ).scalar_one() in (None, "")
    finally:
        with live_engine.begin() as connection:
            connection.execute(
                sa.text("UPDATE platform_subjects SET is_enabled = true WHERE subject_id = :subject_id"),
                {"subject_id": ACTOR_A},
            )


def test_live_publish_and_revise_replay_their_original_version_chain(live_engine: Engine) -> None:
    """Publish and revise retries must preserve one typed immutable successor per operation key."""
    resource_id = uuid4()
    with live_engine.begin() as connection:
        _set_runtime_role(connection)
        actor = _verify(connection)
        repository = cp.ControlPlaneRepository._for_persistence_owner(connection)
        created = repository.create_draft(
            cp.DraftResource(
                resource=_ref("dynamic_roles", resource_id),
                natural_values={"role_code": f"lifecycle-{uuid4().hex}"},
                payload=cp.DynamicRolePayload(display_name="Lifecycle Role"),
                idempotency_key=f"lifecycle-create-{uuid4().hex}",
            ),
            actor,
        )
        report = repository.impact(_ref("dynamic_roles", resource_id), actor)
        publish = kernel_contracts.LifecycleCommand(
            resource=_ref("dynamic_roles", resource_id),
            expected_version=created.version,
            action="publish",
            impact_digest=report.digest,
            idempotency_key=f"lifecycle-publish-{uuid4().hex}",
        )
        published = repository.publish(publish, actor)
        publish_replay = repository.publish(publish, actor)
        revision = cp.RevisionCommand(
            resource=_ref("dynamic_roles", resource_id),
            expected_version=published.version,
            payload=cp.DynamicRolePayload(display_name="Lifecycle Role v2"),
            idempotency_key=f"lifecycle-revise-{uuid4().hex}",
        )
        revised = repository.revise(revision, actor)
        revise_replay = repository.revise(revision, actor)

        assert publish_replay == published
        assert revise_replay == revised
        assert (created.version, published.version, revised.version) == (1, 2, 3)
        assert (created.status, published.status, revised.status) == ("DRAFT", "PUBLISHED", "DRAFT")
        chain = connection.execute(
            sa.text(
                """
                SELECT version, status, previous_version_id
                FROM dynamic_roles
                WHERE tenant_id = :tenant_id AND resource_id = :resource_id
                ORDER BY version
                """
            ),
            {"tenant_id": TENANT_A, "resource_id": resource_id},
        ).all()
        assert chain[0].previous_version_id is None
        assert chain[1].previous_version_id == created.id
        assert chain[2].previous_version_id == published.id


@pytest.mark.parametrize("source_status", ["PUBLISHED", "RETIRED", "REVOKED", "ARCHIVED"])
def test_live_publish_rejects_every_non_draft_source_status(
    live_engine: Engine,
    source_status: str,
) -> None:
    """A fresh idempotency key cannot turn a non-draft version into another publication."""
    resource_id = uuid4()
    with live_engine.begin() as connection:
        connection.exec_driver_sql(f"SET LOCAL app.tenant_id = '{TENANT_A}'")
        connection.exec_driver_sql(f"SET LOCAL app.principal_id = '{ACTOR_A}'")
        connection.exec_driver_sql(f"SET LOCAL app.correlation_id = '{uuid4()}'")
        connection.execute(
            sa.text(
                """
                INSERT INTO dynamic_roles
                    (id, tenant_id, resource_id, version, status, created_by, updated_by,
                     digest, natural_key, role_code, payload,
                     idempotency_operation, idempotency_key)
                VALUES
                    (:id, :tenant_id, :resource_id, 1, :status, :actor, :actor,
                     :digest, :natural_key, :role_code, CAST(:payload AS jsonb),
                     'create_draft', :idempotency_key)
                """
            ),
            {
                "id": uuid4(),
                "tenant_id": TENANT_A,
                "resource_id": resource_id,
                "status": source_status,
                "actor": ACTOR_A,
                "digest": "a" * 64,
                "natural_key": f"invalid-source-{source_status}-{uuid4().hex}",
                "role_code": f"invalid-source-{source_status}-{uuid4().hex}",
                "payload": '{"schema_version":"1.0"}',
                "idempotency_key": f"invalid-source-create-{source_status}-{uuid4().hex}",
            },
        )
        _set_runtime_role(connection)
        actor = _verify(connection)
        repository = cp.ControlPlaneRepository._for_persistence_owner(connection)
        report = repository.impact(_ref("dynamic_roles", resource_id), actor)

        with pytest.raises(cp.LifecycleConflict) as raised:
            repository.publish(
                kernel_contracts.LifecycleCommand(
                    resource=_ref("dynamic_roles", resource_id),
                    expected_version=1,
                    action="publish",
                    impact_digest=report.digest,
                    idempotency_key=f"invalid-source-publish-{source_status}-{uuid4().hex}",
                ),
                actor,
            )

        assert raised.value.source_status == source_status
        assert connection.execute(
            sa.text(
                "SELECT count(*) FROM dynamic_roles "
                "WHERE tenant_id = :tenant_id AND resource_id = :resource_id"
            ),
            {"tenant_id": TENANT_A, "resource_id": resource_id},
        ).scalar_one() == 1


@pytest.mark.parametrize(
    ("table_name", "natural_column", "invalid_kind"),
    [
        ("positions_groups", "position_group_key", "Role"),
        ("policy_versions", "policy_key", "Policy"),
        ("tenant_domains", "domain_name", "Domain"),
        ("quotas", "quota_key", "Limit"),
        ("dictionaries", "dictionary_key", "Glossary"),
        ("notification_channels", "channel_key", "Email"),
        ("themes_locales", "theme_locale_key", "Translation"),
    ],
)
def test_live_combined_lifecycle_discriminators_reject_unknown_kinds(
    live_engine: Engine,
    table_name: str,
    natural_column: str,
    invalid_kind: str,
) -> None:
    """Combined tables must reject kinds outside their two declared lifecycle objects."""
    with live_engine.begin() as connection:
        _set_runtime_role(connection)
        actor = _verify(connection)
        with pytest.raises(ValueError, match="resource_kind"):
            cp.ControlPlaneRepository._for_persistence_owner(connection).create_draft(
                cp.DraftResource(
                    resource=_ref(table_name, uuid4()),
                    natural_values={
                        "resource_kind": invalid_kind,
                        natural_column: f"invalid-{uuid4().hex}",
                    },
                    payload=cp.PAYLOAD_MODELS[table_name](),
                    idempotency_key=f"invalid-kind-{uuid4().hex}",
                ),
                actor,
            )


def test_live_rls_denies_cross_tenant_reads_and_typed_publish(live_engine: Engine) -> None:
    """Tenant B cannot see or publish tenant A's typed role even when it knows the UUID."""
    with live_engine.begin() as connection:
        _set_runtime_role(connection)
        actor_a = _verify(connection)
        created = _create(
            connection,
            resource_type="dynamic_roles",
            actor=actor_a,
            idempotency_key=f"tenant-a-role-{uuid4().hex}",
        )

    with live_engine.begin() as connection:
        _set_runtime_role(connection)
        actor_b = _verify(connection, tenant_id=TENANT_B, principal_id=ACTOR_B)
        repository = cp.ControlPlaneRepository._for_persistence_owner(connection)
        with pytest.raises(cp.NotFound):
            repository.impact(_ref("dynamic_roles", created.resource_id), actor_b)
        with pytest.raises(cp.NotFound):
            repository.publish(
                kernel_contracts.LifecycleCommand(
                    resource=_ref("dynamic_roles", created.resource_id),
                    expected_version=1,
                    action="publish",
                    impact_digest="b" * 64,
                    idempotency_key=f"tenant-b-publish-{uuid4().hex}",
                ),
                actor_b,
            )


@pytest.mark.parametrize("table_name", ALL_TABLES)
def test_live_missing_malformed_stale_and_cross_tenant_context_fail_closed_for_every_table(
    live_engine: Engine,
    table_name: str,
) -> None:
    """Every table policy must require complete, current tenant/principal/correlation context."""
    with live_engine.begin() as connection:
        connection.exec_driver_sql(f"SET LOCAL app.tenant_id = '{TENANT_A}'")
        connection.exec_driver_sql(f"SET LOCAL app.principal_id = '{ACTOR_A}'")
        connection.exec_driver_sql(f"SET LOCAL app.correlation_id = '{uuid4()}'")
        _raw_insert_resource(
            connection,
            resource_type="dynamic_roles" if table_name == "control_plane_outbox" else table_name,
            tenant_id=TENANT_A,
            row_actor=ACTOR_A,
        )

    context_cases = (
        ("", "", ""),
        (str(TENANT_A), "", str(uuid4())),
        ("not-a-uuid", str(ACTOR_A), str(uuid4())),
        (str(TENANT_A), "not-a-uuid", str(uuid4())),
        (str(TENANT_A), str(DISABLED_A), str(uuid4())),
        (str(TENANT_A), str(ACTOR_B), str(uuid4())),
        (str(TENANT_B), str(ACTOR_B), str(uuid4())),
        (str(TENANT_A), str(ACTOR_A), ""),
        (str(TENANT_A), str(ACTOR_A), "not-a-uuid"),
    )
    with live_engine.begin() as connection:
        _set_runtime_role(connection)
        for tenant_context, principal_context, correlation_context in context_cases:
            connection.execute(
                sa.text("SELECT set_config('app.tenant_id', :value, true)"),
                {"value": tenant_context},
            )
            connection.execute(
                sa.text("SELECT set_config('app.principal_id', :value, true)"),
                {"value": principal_context},
            )
            connection.execute(
                sa.text("SELECT set_config('app.correlation_id', :value, true)"),
                {"value": correlation_context},
            )
            assert connection.execute(
                sa.text(f"SELECT count(*) FROM {table_name}")
            ).scalar_one() == 0

        connection.execute(
            sa.text("SELECT set_config('app.tenant_id', :value, true)"),
            {"value": str(TENANT_A)},
        )
        connection.execute(
            sa.text("SELECT set_config('app.principal_id', :value, true)"),
            {"value": str(ACTOR_A)},
        )
        connection.execute(
            sa.text("SELECT set_config('app.correlation_id', :value, true)"),
            {"value": str(uuid4())},
        )
        assert connection.execute(sa.text(f"SELECT count(*) FROM {table_name}")).scalar_one() > 0


@pytest.mark.parametrize("table_name", tuple(NATURAL_COLUMNS))
def test_live_write_triggers_reject_invalid_or_impersonated_principal_context_for_every_resource(
    live_engine: Engine,
    table_name: str,
) -> None:
    """Trigger guards must safely parse the GUC and bind row actors to the current enabled subject."""
    cases = (
        ("", ACTOR_A),
        ("not-a-uuid", ACTOR_A),
        (str(DISABLED_A), DISABLED_A),
        (str(ACTOR_B), ACTOR_B),
        (str(ACTOR_A), ACTOR_A_ALT),
    )
    for principal_context, row_actor in cases:
        snapshot_sql = sa.text(
            f"SELECT (SELECT count(*) FROM {table_name}), (SELECT count(*) FROM audit_events), "
            "(SELECT count(*) FROM outbox_events), (SELECT count(*) FROM control_plane_outbox), "
            "(SELECT coalesce(jsonb_object_agg(tenant_id::text || ':' || policy_key, watermark_value), '{}'::jsonb) "
            "FROM policy_watermarks)"
        )
        with live_engine.begin() as observer:
            before = observer.execute(snapshot_sql).one()
        with (
            pytest.raises(
                sa.exc.DBAPIError,
                match="control-plane (writers must be the current enabled tenant subject|change context is invalid)",
            ),
            live_engine.begin() as connection,
        ):
            connection.exec_driver_sql(f"SET LOCAL app.tenant_id = '{TENANT_A}'")
            connection.execute(
                sa.text("SELECT set_config('app.principal_id', :value, true)"),
                {"value": principal_context},
            )
            connection.exec_driver_sql(f"SET LOCAL app.correlation_id = '{uuid4()}'")
            _raw_insert_resource(
                connection,
                resource_type=table_name,
                tenant_id=TENANT_A,
                row_actor=row_actor,
            )
        with live_engine.begin() as observer:
            assert observer.execute(snapshot_sql).one() == before


def test_live_pooled_borrower_does_not_inherit_transaction_context(live_engine: Engine) -> None:
    """Committing one borrower must clear all canonical GUCs before the same connection is reused."""
    with live_engine.begin() as connection:
        _set_runtime_role(connection)
        actor = _verify(connection)
        created = _create(
            connection,
            resource_type="dynamic_roles",
            actor=actor,
            idempotency_key=f"pool-role-{uuid4().hex}",
        )
        assert created.tenant_id == TENANT_A

    with live_engine.begin() as connection:
        _set_runtime_role(connection)
        context = connection.execute(
            sa.text(
                """
                SELECT current_setting('app.tenant_id', true),
                       current_setting('app.principal_id', true),
                       current_setting('app.correlation_id', true)
                """
            )
        ).one()
        assert all(value in (None, "") for value in context)
        assert connection.execute(sa.text("SELECT count(*) FROM dynamic_roles")).scalar_one() == 0
