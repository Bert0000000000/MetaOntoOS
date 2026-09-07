"""Isolated PostgreSQL check for the real RuntimeService identity boundary."""

from __future__ import annotations

import os
import sys
from pathlib import Path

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

from mate_order_insight.runtime_adapter import OrderRuntimeAdapter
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
            with pytest.raises(RuntimeRepositoryAuthorityError, match="bound verified principal"):
                OrderRuntimeAdapter(runtime).prepare(_context())
    finally:
        engine.dispose()
