"""Read-only, tenant-bound order source boundary for the bounded 5B slice.

The adapter reads the platform's immutable source-reference projection and
returns the pure order snapshot value used by the evidence chain.  It does not
create or mutate source facts and does not claim a live acceptance datasource.
"""

from __future__ import annotations

import re
from collections.abc import Mapping
from datetime import datetime
from typing import Any, Protocol, cast
from uuid import UUID

from mate_tech_orchestrator.order_review.source import OrderSnapshot
from sqlalchemy import text

_POSITIVE_DECIMAL = re.compile(r"^[1-9][0-9]*$")

_ORDER_SOURCE_SQL = text(
    """
    SELECT
      o.tenant_id AS tenant_id,
      o.id AS order_id,
      o.source_system AS source_system,
      o.source_order_id AS source_order_id,
      o.source_reference_digest AS source_reference_digest,
      o.source_authorization_digest AS source_authorization_digest,
      o.fact_digest AS order_fact_digest,
      s.source_version AS source_version,
      s.source_watermark AS source_watermark,
      s.source_snapshot_digest AS source_snapshot_digest,
      s.data_product_digest AS data_product_digest,
      s.schema_digest AS schema_digest,
      s.logical_query_digest AS logical_query_digest,
      s.physical_query_digest AS physical_query_digest,
      s.captured_at AS captured_at,
      s.fact_digest AS snapshot_fact_digest,
      count(*) OVER (
        PARTITION BY s.captured_at, s.created_at
      ) AS latest_candidate_count
    FROM public.orders AS o
    INNER JOIN public.order_source_snapshots AS s
      ON s.tenant_id = o.tenant_id
     AND s.order_id = o.id
     AND s.source_system = o.source_system
     AND s.source_order_id = o.source_order_id
    WHERE o.tenant_id = :tenant_id
      AND o.id = :order_id
    ORDER BY s.captured_at DESC, s.created_at DESC
    LIMIT 1
    """
)


class _ResultLike(Protocol):
    def one_or_none(self) -> Any:
        ...


class _ConnectionLike(Protocol):
    def __enter__(self) -> _ConnectionLike:  # noqa: PYI034
        ...

    def __exit__(self, *_args: object) -> None:
        ...

    def execute(self, statement: Any, parameters: Mapping[str, object]) -> _ResultLike:
        ...


class _EngineLike(Protocol):
    def connect(self) -> _ConnectionLike:
        ...


class SourceNotFound(LookupError):
    """No source projection exists for the requested tenant and order."""


class CrossTenantSource(PermissionError):
    """The source returned a row that is not owned by the requested tenant."""


class StaleOrderSource(ValueError):
    """The requested source version or watermark is no longer current."""


class AmbiguousOrderSource(ValueError):
    """Multiple snapshots share the newest source observation timestamps."""


def _non_empty_binding(value: str, field_name: str) -> str:
    if not isinstance(value, str) or not value or value != value.strip():
        raise ValueError(f"{field_name} must be non-empty")
    return value


def _source_version(value: str) -> tuple[str, int]:
    value = _non_empty_binding(value, "source_version")
    if _POSITIVE_DECIMAL.fullmatch(value) is None:
        raise ValueError("source_version must be a positive decimal version")
    return value, int(value)


def _mapping(row: object) -> Mapping[str, object]:
    candidate = getattr(row, "_mapping", row)
    if not isinstance(candidate, Mapping):
        raise TypeError("source row must expose a mapping")
    return candidate


def _required(row: Mapping[str, object], field_name: str) -> object:
    try:
        value = row[field_name]
    except KeyError as exc:
        raise ValueError(f"source row is missing {field_name}") from exc
    if value is None:
        raise ValueError(f"source row has null {field_name}")
    return value


def _row_uuid(row: Mapping[str, object], field_name: str) -> UUID:
    value = _required(row, field_name)
    if isinstance(value, UUID):
        return value
    try:
        return UUID(str(value))
    except (TypeError, ValueError) as exc:
        raise ValueError(f"source row has invalid {field_name}") from exc


def _row_text(row: Mapping[str, object], field_name: str) -> str:
    value = _required(row, field_name)
    if not isinstance(value, str) or not value:
        raise ValueError(f"source row has invalid {field_name}")
    return value


class PostgresOrderSource:
    """Read one current, immutable source snapshot through a SQLAlchemy Engine."""

    def __init__(self, engine: _EngineLike) -> None:
        self._engine = engine

    def load_order(
        self,
        *,
        tenant_id: UUID,
        order_id: UUID,
        source_version: str,
        source_watermark: str,
    ) -> OrderSnapshot:
        """Load a source snapshot whose version and watermark match exactly.

        The query is tenant-scoped and the expected source binding is checked
        after selecting the newest immutable source projection.  A changed
        source is therefore stale rather than silently substituted.
        """
        if not isinstance(tenant_id, UUID):
            raise TypeError("tenant_id must be a UUID")
        if not isinstance(order_id, UUID):
            raise TypeError("order_id must be a UUID")
        expected_version, expected_order_version = _source_version(source_version)
        expected_watermark = _non_empty_binding(source_watermark, "source_watermark")

        with self._engine.connect() as connection:
            result = connection.execute(
                _ORDER_SOURCE_SQL,
                {"tenant_id": tenant_id, "order_id": order_id},
            )
            raw_row = result.one_or_none()

        if raw_row is None:
            raise SourceNotFound("order source projection was not found")

        row = _mapping(raw_row)
        returned_tenant = _row_uuid(row, "tenant_id")
        if returned_tenant != tenant_id:
            raise CrossTenantSource("order source row belongs to another tenant")
        returned_order = _row_uuid(row, "order_id")
        if returned_order != order_id:
            raise SourceNotFound("order source projection was not found")

        candidate_count = _required(row, "latest_candidate_count")
        if type(candidate_count) is not int or candidate_count < 1:
            raise ValueError("source row has invalid latest_candidate_count")
        if candidate_count > 1:
            raise AmbiguousOrderSource("latest order source projection is ambiguous")

        actual_version = _row_text(row, "source_version")
        actual_watermark = _row_text(row, "source_watermark")
        if actual_version != expected_version or actual_watermark != expected_watermark:
            raise StaleOrderSource(
                "order source version or watermark is stale: "
                f"expected ({expected_version}, {expected_watermark}), "
                f"got ({actual_version}, {actual_watermark})"
            )

        attributes: dict[str, Any] = {
            "source_system": _row_text(row, "source_system"),
            "source_order_id": _row_text(row, "source_order_id"),
            "source_reference_digest": _row_text(row, "source_reference_digest"),
            "source_authorization_digest": _row_text(row, "source_authorization_digest"),
            "order_fact_digest": _row_text(row, "order_fact_digest"),
            "source_snapshot_digest": _row_text(row, "source_snapshot_digest"),
            "data_product_digest": _row_text(row, "data_product_digest"),
            "schema_digest": _row_text(row, "schema_digest"),
            "logical_query_digest": _row_text(row, "logical_query_digest"),
            "physical_query_digest": _row_text(row, "physical_query_digest"),
            "snapshot_fact_digest": _row_text(row, "snapshot_fact_digest"),
        }
        captured_at = _required(row, "captured_at")
        if not isinstance(captured_at, datetime):
            raise TypeError("source row has invalid captured_at")
        return OrderSnapshot(
            tenant_id=tenant_id,
            order_id=order_id,
            order_version=expected_order_version,
            source_watermark=expected_watermark,
            captured_at=captured_at,
            # OrderSnapshot owns canonical freezing at its value boundary.
            attributes=cast(Any, attributes),
        )


__all__ = [
    "AmbiguousOrderSource",
    "CrossTenantSource",
    "PostgresOrderSource",
    "SourceNotFound",
    "StaleOrderSource",
]
