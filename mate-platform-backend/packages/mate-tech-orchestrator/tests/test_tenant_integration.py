from __future__ import annotations

import json
from datetime import UTC, datetime, timedelta
from uuid import uuid4

import pytest
import sqlalchemy as sa
from conftest import (
    EMPLOYEE_A_ALT,
    EMPLOYEE_B,
    HUMAN_A_ALT,
    HUMAN_B,
    TENANT_A,
    TENANT_B,
    _alembic_config,
    verified_principal,
)
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey
from mate_tech_db.maintenance_rollback import verify_maintenance_rollback_attestation
from sqlalchemy import Engine, inspect
from sqlalchemy.engine import make_url
from test_runtime_ledger import EXPECTED_TABLES

from alembic import command


def _assert_runtime_context_cleared(connection: sa.Connection) -> None:
    context = connection.execute(
        sa.text(
            "SELECT current_setting('app.tenant_id', true), "
            "current_setting('app.principal_id', true), "
            "current_setting('app.correlation_id', true), "
            "current_setting('role', true)"
        )
    ).one()
    assert all(value in (None, "", "none") for value in context)


@pytest.mark.parametrize("table_name", sorted(EXPECTED_TABLES))
def test_every_runtime_table_fails_closed_without_complete_current_context(
    live_engine: Engine, table_name: str
) -> None:
    with live_engine.begin() as connection:
        connection.exec_driver_sql("SET LOCAL ROLE metaplatform_runtime_app")
        assert (
            connection.execute(
                sa.text(f"SELECT count(*) FROM {table_name}")
            ).scalar_one()
            == 0
        )
        connection.execute(
            sa.text("SELECT set_config('app.tenant_id', :value, true)"),
            {"value": str(TENANT_A)},
        )
        connection.execute(
            sa.text("SELECT set_config('app.principal_id', :value, true)"),
            {"value": "not-a-uuid"},
        )
        connection.execute(
            sa.text("SELECT set_config('app.correlation_id', :value, true)"),
            {"value": str(uuid4())},
        )
        assert (
            connection.execute(
                sa.text(f"SELECT count(*) FROM {table_name}")
            ).scalar_one()
            == 0
        )


def test_cross_tenant_read_is_empty_even_when_resource_id_is_known(
    live_engine: Engine, seeded_authority: dict[str, object]
) -> None:
    run = seeded_authority["run"]
    with live_engine.begin() as connection:
        connection.exec_driver_sql("SET LOCAL ROLE metaplatform_runtime_app")
        principal_b = verified_principal(
            connection,
            tenant_id=TENANT_B,
            human_id=HUMAN_B,
            employee_id=EMPLOYEE_B,
        )
        from mate_tech_orchestrator.runtime.repository import (
            RuntimeRepository,
            RuntimeResourceNotFound,
        )

        with pytest.raises(RuntimeResourceNotFound):
            RuntimeRepository(connection).get_run(run.id, principal_b)


def test_host_session_read_reauthorizes_tenant_and_dual_subject(
    live_engine: Engine, seeded_authority: dict[str, object]
) -> None:
    from mate_tech_orchestrator.runtime.repository import (
        RuntimeRepository,
        RuntimeResourceNotFound,
    )

    host = seeded_authority["host"]
    with live_engine.begin() as connection:
        principal = verified_principal(connection)
        visible = RuntimeRepository(connection).get_host_session(host.id, principal)
        assert visible.id == host.id
        assert visible.business_session_id == seeded_authority["session"].id

        principal_b = verified_principal(
            connection,
            tenant_id=TENANT_B,
            human_id=HUMAN_B,
            employee_id=EMPLOYEE_B,
        )
        with pytest.raises(RuntimeResourceNotFound):
            RuntimeRepository(connection).get_host_session(host.id, principal_b)


@pytest.mark.parametrize(
    ("column", "value"),
    (
        ("created_by_human_id", HUMAN_A_ALT),
        ("authorization_digest", "f" * 64),
        ("policy_watermark", "policy-stale"),
        ("relationship_watermark", "relationship-stale"),
        ("revocation_watermark", "revocation-stale"),
        ("state", "CLOSED"),
        ("state", "ARCHIVED"),
    ),
)
def test_work_item_read_fails_closed_when_owning_session_visibility_changes(
    live_engine: Engine,
    seeded_authority: dict[str, object],
    column: str,
    value: object,
) -> None:
    """A WorkItem has no independent visibility authority outside its session."""

    from mate_tech_orchestrator.runtime.repository import (
        RuntimeRepository,
        RuntimeResourceNotFound,
    )

    item = seeded_authority["item"]
    session = seeded_authority["session"]
    with live_engine.connect() as connection:
        transaction = connection.begin()
        try:
            principal = verified_principal(connection)
            assert RuntimeRepository(connection).get_work_item(item.id, principal).id == item.id
            connection.execute(
                sa.text(f"UPDATE business_sessions SET {column} = :value WHERE id = :id"),
                {"value": value, "id": session.id},
            )
            with pytest.raises(RuntimeResourceNotFound):
                RuntimeRepository(connection).get_work_item(item.id, principal)
        finally:
            transaction.rollback()


def test_work_item_read_hides_known_identifier_from_another_tenant(
    live_engine: Engine, seeded_authority: dict[str, object]
) -> None:
    """Cross-tenant callers receive the same absent result as an unknown WorkItem."""

    from mate_tech_orchestrator.runtime.repository import (
        RuntimeRepository,
        RuntimeResourceNotFound,
    )

    with live_engine.begin() as connection:
        principal_b = verified_principal(
            connection,
            tenant_id=TENANT_B,
            human_id=HUMAN_B,
            employee_id=EMPLOYEE_B,
        )
        with pytest.raises(RuntimeResourceNotFound):
            RuntimeRepository(connection).get_work_item(seeded_authority["item"].id, principal_b)


def test_work_item_read_hides_known_identifier_from_wrong_same_tenant_employee(
    live_engine: Engine, seeded_authority: dict[str, object]
) -> None:
    """A current but unrelated employee subject cannot read another employee's item."""

    from mate_tech_orchestrator.runtime.repository import (
        RuntimeRepository,
        RuntimeResourceNotFound,
    )

    with live_engine.begin() as connection:
        wrong_employee = verified_principal(connection, employee_id=EMPLOYEE_A_ALT)
        with pytest.raises(RuntimeResourceNotFound):
            RuntimeRepository(connection).get_work_item(
                seeded_authority["item"].id, wrong_employee
            )


def test_transaction_context_is_cleared_for_the_next_pooled_borrower(
    live_engine: Engine, seeded_authority: dict[str, object]
) -> None:
    from mate_tech_orchestrator.runtime.repository import RuntimeRepository

    with live_engine.begin() as connection:
        principal = verified_principal(connection)
        RuntimeRepository(connection).get_run(seeded_authority["run"].id, principal)
        _assert_runtime_context_cleared(connection)

    with live_engine.begin() as connection:
        connection.exec_driver_sql("SET LOCAL ROLE metaplatform_runtime_app")
        assert (
            connection.execute(
                sa.text("SELECT count(*) FROM employee_runs")
            ).scalar_one()
            == 0
        )


def test_database_error_context_is_reset_before_connection_pool_reuse(
    live_engine: Engine,
) -> None:
    from mate_tech_orchestrator.runtime.repository import RuntimeRepository

    with live_engine.begin() as connection:
        principal = verified_principal(connection)

    with (
        pytest.raises(sa.exc.DBAPIError),
        live_engine.begin() as connection,
        RuntimeRepository(connection).transaction(principal),
    ):
        connection.exec_driver_sql("SELECT 1 / 0")

    with live_engine.begin() as connection:
        _assert_runtime_context_cleared(connection)
        connection.exec_driver_sql("SET LOCAL ROLE metaplatform_runtime_app")
        assert (
            connection.execute(
                sa.text("SELECT count(*) FROM employee_runs")
            ).scalar_one()
            == 0
        )


def test_watermark_advance_revokes_previously_verified_dual_subject(
    live_engine: Engine, seeded_authority: dict[str, object]
) -> None:
    from mate_tech_orchestrator.repositories.sql_store import RuntimePrincipalRevoked
    from mate_tech_orchestrator.runtime.repository import RuntimeRepository

    with live_engine.begin() as connection:
        principal = verified_principal(connection)
    with live_engine.begin() as connection:
        connection.execute(
            sa.text(
                "UPDATE policy_watermarks SET watermark_value = watermark_value + 1 "
                "WHERE tenant_id = :tenant_id AND policy_key = 'runtime.revocation'"
            ),
            {"tenant_id": TENANT_A},
        )
    try:
        with live_engine.begin() as connection:
            with pytest.raises(RuntimePrincipalRevoked):
                RuntimeRepository(connection).get_run(
                    seeded_authority["run"].id, principal
                )
            _assert_runtime_context_cleared(connection)
    finally:
        with live_engine.begin() as connection:
            connection.execute(
                sa.text(
                    "UPDATE policy_watermarks SET watermark_value = 13 "
                    "WHERE tenant_id = :tenant_id AND policy_key = 'runtime.revocation'"
                ),
                {"tenant_id": TENANT_A},
            )


def _record_disposable_maintenance_attestation(
    engine: Engine, database_url: str
) -> None:
    """Exercise real verifier/SQL with disposable inventory fixtures, not Gate evidence."""
    source = "0003b_control_approval_owner_v1"
    target = "0003a_control_seam_canonical_v1"
    login = "tenant_rollback_" + uuid4().hex
    password = uuid4().hex
    with engine.begin() as connection:
        connection.exec_driver_sql(
            f"CREATE ROLE {login} LOGIN PASSWORD '{password}' NOSUPERUSER "
            "NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS"
        )
        connection.exec_driver_sql(
            f"GRANT metaplatform_control_database_executor TO {login}"
        )
    verifier = sa.create_engine(
        make_url(database_url).set(username=login, password=password)
    )
    private_key = Ed25519PrivateKey.generate()
    now = datetime.now(UTC)
    issuer, key_id = "disposable-tenant-rollback", "ephemeral-ed25519"
    try:
        with verifier.begin() as connection:
            assert (
                connection.exec_driver_sql("SELECT session_user").scalar_one() == login
            )
            connection.exec_driver_sql(
                "SET LOCAL ROLE metaplatform_control_database_executor"
            )
            acl_digest = connection.exec_driver_sql(
                "SELECT public.runtime_current_maintenance_acl_digest()"
            ).scalar_one()
        payload = {
            "schema_version": "1.0",
            "kind": "MAINTENANCE_ROLLBACK_ATTESTATION",
            "source_revision": source,
            "target_revision": target,
            "database_identity": str(engine.url.database),
            "topology": "connected-private",
            "environment": "disposable",
            # Synthetic empty-provider/backup facts for database compatibility only.
            "manifest_digest": "a" * 64,
            "migration_receipt_digest": "b" * 64,
            "quiescence_digest": "c" * 64,
            "storage_inventory_digest": "d" * 64,
            "backup_reconciliation_digest": "e" * 64,
            "retained_acl_digest": acl_digest,
            "issuer_id": issuer,
            "signing_key_id": key_id,
            "nonce": uuid4().hex,
            "issued_at": (now - timedelta(seconds=1))
            .isoformat()
            .replace("+00:00", "Z"),
            "expires_at": (now + timedelta(minutes=5))
            .isoformat()
            .replace("+00:00", "Z"),
        }
        canonical = json.dumps(
            payload, ensure_ascii=False, sort_keys=True, separators=(",", ":")
        )
        verified = verify_maintenance_rollback_attestation(
            payload,
            private_key.sign(canonical.encode()),
            private_key.public_key(),
            now=now,
            database_identity=str(engine.url.database),
            source_revision=source,
            target_revision=target,
            topology="connected-private",
            environment="disposable",
            issuer_id=issuer,
            signing_key_id=key_id,
        )
        with verifier.begin() as connection:
            connection.exec_driver_sql(
                "SET LOCAL ROLE metaplatform_control_database_executor"
            )
            attestation_id = connection.execute(
                sa.text(
                    "SELECT public.runtime_record_maintenance_rollback_attestation("
                    "CAST(:payload AS jsonb), :canonical, :digest, :signature, :key, :issuer, :now)"
                ),
                {
                    "payload": canonical,
                    "canonical": canonical,
                    "digest": verified.payload_digest,
                    "signature": verified.signature_digest,
                    "key": key_id,
                    "issuer": issuer,
                    "now": now,
                },
            ).scalar_one()
            assert attestation_id is not None
    finally:
        verifier.dispose()
        with engine.begin() as connection:
            connection.exec_driver_sql(f"DROP ROLE {login}")


def test_upgrade_downgrade_replay_preserves_prior_roots_and_shared_facts(
    live_engine: Engine, database_url: str
) -> None:
    config = _alembic_config(database_url)
    with live_engine.begin() as connection:
        original_head = connection.exec_driver_sql(
            "SELECT version_num FROM alembic_version"
        ).scalar_one()
        root_counts = {
            table: connection.execute(
                sa.text(f"SELECT count(*) FROM {table}")
            ).scalar_one()
            for table in (
                "platform_tenants",
                "platform_subjects",
                "audit_events",
                "outbox_events",
            )
        }
    try:
        # Alembic may commit earlier revision steps before a later guard fails.
        # Test refusal at its exact 0003b edge, then restore the full entry head.
        command.downgrade(config, "0003b_control_approval_owner_v1")
        with pytest.raises(
            sa.exc.DBAPIError, match="deployment-signed maintenance attestation"
        ):
            command.downgrade(config, "0002_control_plane_v1")
        with live_engine.begin() as connection:
            assert (
                connection.exec_driver_sql(
                    "SELECT version_num FROM alembic_version"
                ).scalar_one()
                == "0003b_control_approval_owner_v1"
            )
            for table, count in root_counts.items():
                assert (
                    connection.exec_driver_sql(
                        f"SELECT count(*) FROM {table}"
                    ).scalar_one()
                    == count
                )
        # The attestation is bound specifically to the 0003b -> 0003a edge.
        _record_disposable_maintenance_attestation(live_engine, database_url)
        command.downgrade(config, "0002_control_plane_v1")
        with live_engine.begin() as connection:
            assert (
                connection.exec_driver_sql(
                    "SELECT version_num FROM alembic_version"
                ).scalar_one()
                == "0002_control_plane_v1"
            )
            names = set(inspect(connection).get_table_names())
            assert EXPECTED_TABLES.isdisjoint(names)
            assert set(root_counts) <= names
            for table, count in root_counts.items():
                assert (
                    connection.exec_driver_sql(
                        f"SELECT count(*) FROM {table}"
                    ).scalar_one()
                    == count
                )
    finally:
        # Session-scoped fixtures must be restored to their actual entry revision.
        command.upgrade(config, original_head)
    with live_engine.begin() as connection:
        assert (
            connection.exec_driver_sql(
                "SELECT version_num FROM alembic_version"
            ).scalar_one()
            == original_head
        )
        assert set(inspect(connection).get_table_names()) >= EXPECTED_TABLES
        for table, count in root_counts.items():
            assert (
                connection.exec_driver_sql(f"SELECT count(*) FROM {table}").scalar_one()
                == count
            )
