"""Isolated PostgreSQL check for the real RuntimeService identity boundary."""

from __future__ import annotations

import importlib.util
import os
import sys
from datetime import UTC, datetime, timedelta
from decimal import Decimal
from pathlib import Path
from uuid import uuid4

import pytest
import sqlalchemy as sa

BACKEND_ROOT = Path(__file__).resolve().parents[3]
for package_source in (
    BACKEND_ROOT / "packages" / "mate-kernel" / "src",
    BACKEND_ROOT / "packages" / "mate-tech-orchestrator" / "src",
    BACKEND_ROOT / "services" / "order-insight" / "src",
    Path(__file__).resolve().parent,
):
    if str(package_source) not in sys.path:
        sys.path.insert(0, str(package_source))

from mate_order_insight.runtime_adapter import OrderRuntimeAdapter, OrderWorkContext
from mate_tech_orchestrator.repositories.sql_store import (
    RuntimeRepositoryAuthorityError,
)
from mate_tech_orchestrator.runtime.repository import RuntimeRepository
from mate_tech_orchestrator.runtime.service import RuntimeService
from test_runtime_adapter_postgres import _context, _principal


def test_real_runtime_service_rejects_a_different_verified_principal() -> None:
    database_url = os.environ.get("ORDER_INSIGHT_POSTGRES_URL")
    if not database_url:
        pytest.fail("ORDER_INSIGHT_POSTGRES_URL is required for the live Runtime check")

    engine = sa.create_engine(database_url)
    try:
        with engine.connect() as connection:
            assert connection.execute(sa.text("SELECT 1")).scalar_one() == 1
            bound_principal = _principal()
            runtime = RuntimeService(
                RuntimeRepository(connection), principal=bound_principal
            )

            # _context() contains a distinct sealed principal with the same claims.
            # RuntimeService must reject identity substitution before any write.
            with pytest.raises(
                RuntimeRepositoryAuthorityError, match="bound verified principal"
            ):
                OrderRuntimeAdapter(runtime).prepare(_context())
    finally:
        engine.dispose()


def test_real_runtime_prepare_replays_the_same_authority_graph() -> None:
    """Exercise the current migrated chain, including its prerequisite owner ACLs.

    Foundation records are disposable fixtures. Employee/Control/Runtime facts
    must use the existing restricted owner paths; never bypass their grants.
    """
    if not os.environ.get("ORDER_SOURCE_ISOLATED_TEST", "").startswith(
        "metaplatform-mvp-postgres-"
    ):
        pytest.fail("the disposable MVP PostgreSQL runner is required")
    database_url = os.environ["ORDER_INSIGHT_POSTGRES_URL"]
    spec = importlib.util.spec_from_file_location(
        "order_runtime_authority_fixtures",
        BACKEND_ROOT / "packages" / "mate-tech-orchestrator" / "tests" / "conftest.py",
    )
    assert spec is not None and spec.loader is not None
    fixtures = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(fixtures)
    engine = sa.create_engine(database_url)
    try:
        fixtures._seed_foundation(engine)
        authority = fixtures.employee_authority.__wrapped__(engine)
        with fixtures.authority_login_connection(
            engine,
            database_url,
            authority_role="metaplatform_runtime_app",
            login_name=f"order_prepare_{uuid4().hex}",
        ) as connection:
            principal = fixtures.verified_principal(connection)
            context = OrderWorkContext(
                tenant_id=principal.tenant_id,
                order_ref=f"order-{uuid4().hex}",
                principal=principal,
                user_context_projection_digest=authority["control_plane"][
                    "projection"
                ].digest,
                employee_instance_id=authority["instance"].id,
                employee_version_id=authority["version"].id,
                employee_version_digest=authority["version"].digest,
                assignment_id=authority["assignment"].id,
                assignment_digest=authority["assignment"].digest,
                ontology_digest=fixtures.DIGESTS["ontology"],
                model_policy_digest=fixtures.DIGESTS["model"],
                knowledge_policy_digest=fixtures.DIGESTS["knowledge"],
                memory_policy_digest=fixtures.DIGESTS["memory"],
                capability_catalog_digest=fixtures.DIGESTS["catalog"],
                configuration_digest=fixtures.DIGESTS["configuration"],
                scopes=frozenset({"orders.read"}),
                budget=Decimal(10),
                deadline=datetime.now(UTC) + timedelta(minutes=20),
                host="codex",
                host_version="2026.09",
                connector_instance_id=uuid4(),
                host_ttl=timedelta(minutes=10),
                lease_ttl=timedelta(minutes=5),
            )
            runtime = RuntimeService(RuntimeRepository(connection), principal=principal)
            adapter = OrderRuntimeAdapter(runtime)
            first = adapter.prepare(context)
            assert first.lease is not None
            replay = adapter.prepare(context)
            assert replay == first
            runtime.assert_current_lease(first.lease)
            from mate_kernel.runtime.contracts import LeaseToken, StaleLease

            with pytest.raises(StaleLease):
                runtime.assert_current_lease(
                    LeaseToken.model_validate(
                        {
                            **first.lease.model_dump(),
                            "epoch": first.lease.epoch + 1,
                        }
                    )
                )
    finally:
        engine.dispose()
