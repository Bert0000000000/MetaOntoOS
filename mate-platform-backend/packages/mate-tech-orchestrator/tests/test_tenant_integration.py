from __future__ import annotations

from uuid import uuid4

import pytest
import sqlalchemy as sa
from conftest import (
    EMPLOYEE_B,
    HUMAN_B,
    TENANT_A,
    TENANT_B,
    _alembic_config,
    verified_principal,
)
from sqlalchemy import Engine, inspect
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


def test_upgrade_downgrade_replay_preserves_prior_roots_and_shared_facts(
    live_engine: Engine, database_url: str
) -> None:
    config = _alembic_config(database_url)
    with live_engine.begin() as connection:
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
    command.downgrade(config, "0002_control_plane_v1")
    with live_engine.begin() as connection:
        names = set(inspect(connection).get_table_names())
        assert EXPECTED_TABLES.isdisjoint(names)
        assert {
            "platform_tenants",
            "platform_subjects",
            "audit_events",
            "outbox_events",
        } <= names
        for table, count in root_counts.items():
            assert (
                connection.execute(
                    sa.text(f"SELECT count(*) FROM {table}")
                ).scalar_one()
                == count
            )
    command.upgrade(config, "0003_runtime_employee_artifact_core_v1")
    with live_engine.begin() as connection:
        assert set(inspect(connection).get_table_names()) >= EXPECTED_TABLES
