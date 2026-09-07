"""Live PostgreSQL checks for the order schema consumer boundary.

This suite is intentionally run only by scripts/test-mvp-postgres.ps1.  It
does not seed, modify, or substitute Runtime/Artifact/Approval facts.
"""

from __future__ import annotations

import importlib
import os
import sys
from pathlib import Path
from uuid import UUID

import pytest
import sqlalchemy as sa

BACKEND_ROOT = Path(__file__).resolve().parents[3]
SERVICE_SOURCE = BACKEND_ROOT / "services" / "order-insight" / "src"
if str(SERVICE_SOURCE) not in sys.path:
    sys.path.insert(0, str(SERVICE_SOURCE))


def _database_url() -> str:
    value = os.environ.get("ORDER_INSIGHT_POSTGRES_URL")
    assert value, "ORDER_INSIGHT_POSTGRES_URL is required for the live order suite"
    return value


ORDER_TABLES = (
    "orders",
    "order_source_snapshots",
    "order_evidence_links",
    "order_action_requests",
    "order_action_effects",
)
ORDER_APP_ROLE = "metaplatform_order_insight_app"
PUBLIC_PROBE_ROLE = "metaplatform_order_public_probe"
TENANT_A = UUID("00000000-0000-0000-0000-0000000000a1")
TENANT_B = UUID("00000000-0000-0000-0000-0000000000b2")
HUMAN_A = UUID("00000000-0000-0000-0000-0000000000c3")
HUMAN_B = UUID("00000000-0000-0000-0000-0000000000d4")
CORRELATION = UUID("00000000-0000-0000-0000-0000000000e5")


def _digest(character: str) -> str:
    return character * 64


def _seed_tenant_order_facts(connection: sa.Connection) -> None:
    """Seed only disposable reference facts as the isolated database administrator."""
    for tenant, human, code in (
        (TENANT_A, HUMAN_A, "order-rls-a"),
        (TENANT_B, HUMAN_B, "order-rls-b"),
    ):
        connection.execute(
            sa.text(
                "INSERT INTO public.platform_tenants "
                "(tenant_id, tenant_code, tenant_name) VALUES (:tenant, :code, :code)"
            ),
            {"tenant": tenant, "code": code},
        )
        connection.execute(
            sa.text(
                "INSERT INTO public.platform_subjects "
                "(subject_id, tenant_id, subject_type, subject_locator) "
                "VALUES (:human, :tenant, 'human', :code)"
            ),
            {"human": human, "tenant": tenant, "code": code},
        )
        connection.execute(
            sa.text(
                "INSERT INTO public.orders "
                "(tenant_id, source_system, source_order_id, source_reference_digest, "
                "source_authorization_digest, observed_at, fact_digest) VALUES "
                "(:tenant, 'sap', :code, :reference_digest, :authorization_digest, "
                "timezone('utc', now()), :fact_digest)"
            ),
            {
                "tenant": tenant,
                "code": code,
                "reference_digest": _digest("a" if tenant == TENANT_A else "b"),
                "authorization_digest": _digest("c" if tenant == TENANT_A else "d"),
                "fact_digest": _digest("e" if tenant == TENANT_A else "f"),
            },
        )


def _assert_role_cannot_mutate_order_facts(engine: sa.Engine, role: str) -> None:
    """Check every fact table against every direct DML verb under one real role."""
    for table in ORDER_TABLES:
        for statement in (
            f"INSERT INTO public.{table} DEFAULT VALUES",
            f"UPDATE public.{table} SET tenant_id = tenant_id WHERE false",
            f"DELETE FROM public.{table} WHERE false",
            f"TRUNCATE TABLE public.{table}",
        ):
            connection = engine.connect()
            try:
                connection.execute(sa.text("BEGIN"))
                connection.execute(sa.text(f"SET LOCAL ROLE {role}"))
                with pytest.raises(sa.exc.ProgrammingError, match="permission denied"):
                    connection.execute(sa.text(statement))
            finally:
                connection.rollback()
                connection.close()


def test_order_schema_is_present_and_runtime_authority_is_not_writable() -> None:
    """The app role receives immutable order facts, never Runtime authority DML."""
    repository_module = importlib.import_module("mate_order_insight.repository")
    repository = repository_module.OrderInsightRepository(sa.create_engine(_database_url()))
    try:
        assert repository.schema_tables() == (
            "orders",
            "order_source_snapshots",
            "order_evidence_links",
            "order_action_requests",
            "order_action_effects",
        )
    finally:
        repository.dispose()

    engine = sa.create_engine(_database_url())
    try:
        with engine.connect() as connection:
            tables = connection.execute(
                sa.text(
                    "SELECT c.relname, c.relrowsecurity, c.relforcerowsecurity "
                    "FROM pg_class c WHERE c.oid = ANY("
                    "ARRAY['orders'::regclass, 'order_source_snapshots'::regclass, "
                    "'order_evidence_links'::regclass, 'order_action_requests'::regclass, "
                    "'order_action_effects'::regclass]) ORDER BY c.relname"
                )
            ).all()
            assert len(tables) == 5
            assert all(row.relrowsecurity and row.relforcerowsecurity for row in tables)

            assert connection.execute(
                sa.text(
                    "SELECT has_table_privilege("
                    "'metaplatform_order_insight_app', 'employee_runs', 'INSERT')"
                )
            ).scalar_one() is False
            assert connection.execute(
                sa.text(
                    "SELECT has_table_privilege("
                    "'metaplatform_order_insight_app', 'artifacts', 'UPDATE')"
                )
            ).scalar_one() is False
            assert connection.execute(
                sa.text(
                    "SELECT has_table_privilege("
                    "'metaplatform_order_insight_app', 'approval_records', 'DELETE')"
                )
            ).scalar_one() is False
    finally:
        engine.dispose()


def test_order_schema_has_source_and_effect_idempotency_constraints() -> None:
    """Source versions and external side effects have database-enforced keys."""
    engine = sa.create_engine(_database_url())
    try:
        with engine.connect() as connection:
            names = set(
                connection.execute(
                    sa.text(
                        "SELECT conname FROM pg_constraint "
                        "WHERE conname IN ("
                        "'uq_order_snapshot_source_version', "
                        "'uq_order_action_effect_run_idempotency')"
                    )
                ).scalars()
            )
            assert names == {
                "uq_order_snapshot_source_version",
                "uq_order_action_effect_run_idempotency",
            }
    finally:
        engine.dispose()


def test_order_app_and_public_roles_are_denied_all_order_fact_dml() -> None:
    """The inactive slice gives neither its app role nor PUBLIC a write backdoor."""
    engine = sa.create_engine(_database_url())
    try:
        _assert_role_cannot_mutate_order_facts(engine, ORDER_APP_ROLE)
        _assert_role_cannot_mutate_order_facts(engine, PUBLIC_PROBE_ROLE)
    finally:
        engine.dispose()


def test_order_facts_are_append_only_and_rls_requires_matching_tenant_subject() -> None:
    """Real facts reject mutation; an authorized tenant cannot read another tenant."""
    engine = sa.create_engine(_database_url())
    try:
        with engine.begin() as connection:
            _seed_tenant_order_facts(connection)

        for statement in (
            (
                "UPDATE public.orders SET source_order_id = 'mutated' "
                "WHERE tenant_id = :tenant"
            ),
            "DELETE FROM public.orders WHERE tenant_id = :tenant",
        ):
            with (
                engine.begin() as connection,
                pytest.raises(sa.exc.ProgrammingError, match="order facts are append-only"),
            ):
                connection.execute(sa.text(statement), {"tenant": TENANT_A})

        with engine.begin() as connection:
            connection.execute(sa.text(f"SET LOCAL ROLE {ORDER_APP_ROLE}"))
            for name, value in (
                ("app.tenant_id", str(TENANT_A)),
                ("app.principal_id", str(HUMAN_A)),
                ("app.correlation_id", str(CORRELATION)),
            ):
                connection.execute(sa.text("SELECT set_config(:name, :value, true)"), {"name": name, "value": value})
            assert connection.execute(sa.text("SELECT public.runtime_context_authorized()")).scalar_one() is True
            assert connection.execute(
                sa.text("SELECT source_order_id FROM public.orders ORDER BY source_order_id")
            ).scalars().all() == ["order-rls-a"]

        with engine.begin() as connection:
            connection.execute(sa.text(f"SET LOCAL ROLE {ORDER_APP_ROLE}"))
            for name, value in (
                ("app.tenant_id", str(TENANT_B)),
                ("app.principal_id", str(HUMAN_A)),
                ("app.correlation_id", str(CORRELATION)),
            ):
                connection.execute(sa.text("SELECT set_config(:name, :value, true)"), {"name": name, "value": value})
            assert connection.execute(sa.text("SELECT public.runtime_context_authorized()")).scalar_one() is False
            assert connection.execute(sa.text("SELECT count(*) FROM public.orders")).scalar_one() == 0

        with engine.begin() as connection:
            connection.execute(sa.text(f"SET LOCAL ROLE {ORDER_APP_ROLE}"))
            for name, value in (
                ("app.tenant_id", str(TENANT_A)),
                ("app.principal_id", str(HUMAN_B)),
                ("app.correlation_id", str(CORRELATION)),
            ):
                connection.execute(sa.text("SELECT set_config(:name, :value, true)"), {"name": name, "value": value})
            assert connection.execute(sa.text("SELECT public.runtime_context_authorized()")).scalar_one() is False
            assert connection.execute(sa.text("SELECT count(*) FROM public.orders")).scalar_one() == 0
    finally:
        engine.dispose()
