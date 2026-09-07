"""Focused 5B tests for the read-only order source adapter.

These tests exercise the SQL boundary with an injected connection fake.  They
do not claim a configured acceptance datasource, PostgreSQL RLS, or a live
business source.
"""

from __future__ import annotations

import inspect
import sys
from collections.abc import Mapping
from datetime import UTC, datetime
from pathlib import Path
from typing import Any
from uuid import UUID

import pytest

BACKEND_ROOT = Path(__file__).resolve().parents[3]
SERVICE_SOURCE = BACKEND_ROOT / "services" / "order-insight" / "src"
ORCHESTRATOR_SOURCE = BACKEND_ROOT / "packages" / "mate-tech-orchestrator" / "src"
for package_source in (SERVICE_SOURCE, ORCHESTRATOR_SOURCE):
    if str(package_source) not in sys.path:
        sys.path.insert(0, str(package_source))

from mate_order_insight.source import (
    CrossTenantSource,
    PostgresOrderSource,
    SourceNotFound,
    StaleOrderSource,
    _ConnectionLike,
)
from mate_tech_orchestrator.order_review.source import OrderSnapshot

TENANT_A = UUID("00000000-0000-0000-0000-0000000000a1")
TENANT_B = UUID("00000000-0000-0000-0000-0000000000b2")
ORDER_ID = UUID("00000000-0000-0000-0000-0000000000c3")
CAPTURED = datetime(2026, 9, 7, 8, 0, tzinfo=UTC)


def _digest(character: str) -> str:
    return character * 64


def _row(*, tenant_id: UUID = TENANT_A, source_version: str = "7", source_watermark: str = "orders:7") -> dict[str, object]:
    return {
        "tenant_id": tenant_id,
        "order_id": ORDER_ID,
        "source_system": "sap",
        "source_order_id": "SO-42",
        "source_version": source_version,
        "source_watermark": source_watermark,
        "source_snapshot_digest": _digest("a"),
        "source_reference_digest": _digest("b"),
        "source_authorization_digest": _digest("c"),
        "order_fact_digest": _digest("d"),
        "data_product_digest": _digest("f"),
        "schema_digest": _digest("1"),
        "logical_query_digest": _digest("2"),
        "physical_query_digest": _digest("3"),
        "snapshot_fact_digest": _digest("4"),
        "captured_at": CAPTURED,
        "latest_candidate_count": 1,
    }


class _Result:
    def __init__(self, row: dict[str, object] | None) -> None:
        self._row = row

    def one_or_none(self) -> dict[str, object] | None:
        return self._row


class _Connection:
    def __init__(self, row: dict[str, object] | None) -> None:
        self.row = row
        self.calls: list[tuple[str, dict[str, object]]] = []

    def __enter__(self) -> _ConnectionLike:
        return self

    def __exit__(self, *_args: object) -> None:
        return None

    def execute(self, statement: Any, parameters: Mapping[str, object]) -> _Result:
        self.calls.append((getattr(statement, "text", str(statement)), dict(parameters)))
        return _Result(self.row)


class _Engine:
    def __init__(self, row: dict[str, object] | None) -> None:
        self.connection = _Connection(row)
        self.connect_count = 0

    def connect(self) -> _ConnectionLike:
        self.connect_count += 1
        return self.connection


def test_load_order_binds_tenant_version_and_watermark_and_returns_immutable_snapshot() -> None:
    engine = _Engine(_row())

    snapshot = PostgresOrderSource(engine).load_order(
        tenant_id=TENANT_A,
        order_id=ORDER_ID,
        source_version="7",
        source_watermark="orders:7",
    )

    assert isinstance(snapshot, OrderSnapshot)
    assert snapshot.tenant_id == TENANT_A
    assert snapshot.order_id == ORDER_ID
    assert snapshot.order_version == 7
    assert snapshot.source_watermark == "orders:7"
    assert snapshot.attributes["source_system"] == "sap"
    assert engine.connect_count == 1
    assert len(engine.connection.calls) == 1
    sql, parameters = engine.connection.calls[0]
    assert "SELECT" in sql.upper()
    assert "INSERT" not in sql.upper()
    assert "UPDATE" not in sql.upper()
    assert "DELETE" not in sql.upper()
    assert parameters == {
        "tenant_id": TENANT_A,
        "order_id": ORDER_ID,
    }


@pytest.mark.parametrize("field", ["source_version", "source_watermark"])
def test_load_order_rejects_blank_source_binding_before_database_access(field: str) -> None:
    engine = _Engine(_row())

    with pytest.raises(ValueError, match=f"{field} must be non-empty"):
        PostgresOrderSource(engine).load_order(
            tenant_id=TENANT_A,
            order_id=ORDER_ID,
            source_version="  " if field == "source_version" else "7",
            source_watermark="  " if field == "source_watermark" else "orders:7",
        )

    assert engine.connect_count == 0


def test_load_order_rejects_a_row_returned_for_another_tenant() -> None:
    engine = _Engine(_row(tenant_id=TENANT_B))

    with pytest.raises(CrossTenantSource, match="tenant"):
        PostgresOrderSource(engine).load_order(
            tenant_id=TENANT_A,
            order_id=ORDER_ID,
            source_version="7",
            source_watermark="orders:7",
        )


@pytest.mark.parametrize(
    ("source_version", "source_watermark"),
    [("6", "orders:6"), ("7", "orders:6"), ("6", "orders:7")],
)
def test_load_order_rejects_stale_source_version_or_watermark(
    source_version: str, source_watermark: str
) -> None:
    engine = _Engine(_row())

    with pytest.raises(StaleOrderSource, match="source"):
        PostgresOrderSource(engine).load_order(
            tenant_id=TENANT_A,
            order_id=ORDER_ID,
            source_version=source_version,
            source_watermark=source_watermark,
        )


def test_load_order_rejects_missing_order_without_cross_tenant_probe() -> None:
    engine = _Engine(None)

    with pytest.raises(SourceNotFound, match="order source"):
        PostgresOrderSource(engine).load_order(
            tenant_id=TENANT_A,
            order_id=ORDER_ID,
            source_version="7",
            source_watermark="orders:7",
        )

    assert len(engine.connection.calls) == 1


def test_source_adapter_is_read_only_and_does_not_own_runtime_or_artifact() -> None:
    source = inspect.getsource(sys.modules["mate_order_insight.source"])
    upper = source.upper()
    assert "INSERT INTO" not in upper
    assert "UPDATE " not in upper
    assert "DELETE FROM" not in upper
    assert "ARTIFACT" not in upper
    assert "RUNTIME" not in upper


@pytest.mark.parametrize("candidate_count", [2, 0, -1, True, "1", None])
def test_source_rejects_ambiguous_or_invalid_candidate_count(candidate_count: object) -> None:
    row = _row()
    row["latest_candidate_count"] = candidate_count
    with pytest.raises(ValueError):
        PostgresOrderSource(_Engine(row)).load_order(
            tenant_id=TENANT_A,
            order_id=ORDER_ID,
            source_version="7",
            source_watermark="orders:7",
        )
