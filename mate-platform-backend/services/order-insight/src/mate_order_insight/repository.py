"""Read-only schema consumer for the order-owned PostgreSQL boundary.

Writes are intentionally deferred to the Runtime-fenced adapter in the next
task.  This module never owns schema creation or shared Runtime/Artifact facts.
"""

from __future__ import annotations

from sqlalchemy import Engine, text

ORDER_SCHEMA_TABLES = (
    "orders",
    "order_source_snapshots",
    "order_evidence_links",
    "order_action_requests",
    "order_action_effects",
)


class OrderInsightRepository:
    """Verify that Alembic installed the immutable order-fact boundary."""

    def __init__(self, engine: Engine) -> None:
        self._engine = engine

    def schema_tables(self) -> tuple[str, ...]:
        """Return the exact order tables after proving every relation exists."""
        with self._engine.connect() as connection:
            present = set(
                connection.execute(
                    text(
                        "SELECT relname FROM pg_class "
                        "WHERE oid = ANY(ARRAY["
                        "'orders'::regclass, 'order_source_snapshots'::regclass, "
                        "'order_evidence_links'::regclass, "
                        "'order_action_requests'::regclass, "
                        "'order_action_effects'::regclass])"
                    )
                ).scalars()
            )
        if present != set(ORDER_SCHEMA_TABLES):
            raise RuntimeError("order schema is not installed by Alembic")
        return ORDER_SCHEMA_TABLES

    def dispose(self) -> None:
        """Release only this consumer's SQLAlchemy engine resources."""
        self._engine.dispose()
