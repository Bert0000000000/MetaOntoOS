"""PostgreSQL claim ledger and a small at-least-once JetStream worker."""

from __future__ import annotations

from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from typing import Any
from uuid import UUID, uuid4

import sqlalchemy as sa

from .nats import (
    DurablePublishAck,
    JetStreamPublisher,
    OutboxEvent,
    OutboxLease,
    OutboxPublishRejected,
    PostgresOutboxNatsAdapter,
)


class OutboxClaimRejected(OutboxPublishRejected):
    """A claim was stale or belonged to another tenant/lease."""


@dataclass(frozen=True, slots=True)
class ClaimedOutboxEvent:
    event: OutboxEvent
    claim_id: UUID
    worker_id: UUID
    lease: OutboxLease
    expires_at: datetime


class PostgresOutboxStore:
    """Durable claim and acknowledgement implementation for 0012."""

    def __init__(self, connection: Any) -> None:
        self._connection = connection

    def claim_next(
        self,
        *,
        tenant_id: UUID,
        worker_id: UUID,
        lease: OutboxLease,
        claim_ttl: timedelta = timedelta(minutes=2),
    ) -> ClaimedOutboxEvent | None:
        if lease.tenant_id != tenant_id:
            raise OutboxClaimRejected("outbox lease tenant mismatch")
        if lease.epoch <= 0 or claim_ttl <= timedelta(0):
            raise OutboxClaimRejected("outbox lease epoch and claim TTL are required")
        row = self._connection.execute(
            sa.text(
                "SELECT o.outbox_event_id,o.tenant_id,o.event_type,o.payload,o.dedupe_key "
                "FROM outbox_events o WHERE o.tenant_id=:tenant_id AND o.status='pending' "
                "AND NOT EXISTS (SELECT 1 FROM event_outbox_claims c WHERE "
                "c.tenant_id=o.tenant_id AND c.outbox_event_id=o.outbox_event_id AND c.status='CLAIMED' "
                "AND c.claim_expires_at > timezone('utc',clock_timestamp())) "
                "ORDER BY o.created_at,o.outbox_event_id FOR UPDATE OF o SKIP LOCKED LIMIT 1"
            ),
            {"tenant_id": tenant_id},
        ).mappings().one_or_none()
        if row is None:
            return None
        # Release an expired claim in the same transaction before inserting a
        # replacement; the partial unique index intentionally keeps only one
        # live CLAIMED row for an outbox event.
        self._connection.execute(
            sa.text(
                "UPDATE event_outbox_claims SET status='EXPIRED' "
                "WHERE tenant_id=:tenant_id AND outbox_event_id=:event_id "
                "AND status='CLAIMED' AND claim_expires_at <= timezone('utc',clock_timestamp())"
            ),
            {"tenant_id": tenant_id, "event_id": row["outbox_event_id"]},
        )
        claim_id = uuid4()
        expires = datetime.now(UTC) + claim_ttl
        self._connection.execute(
            sa.text(
                "INSERT INTO event_outbox_claims "
                "(claim_id,tenant_id,outbox_event_id,worker_id,lease_id,lease_epoch,claim_expires_at) "
                "VALUES (:claim_id,:tenant_id,:event_id,:worker_id,:lease_id,:epoch,:expires)"
            ),
            {
                "claim_id": claim_id,
                "tenant_id": tenant_id,
                "event_id": row["outbox_event_id"],
                "worker_id": worker_id,
                "lease_id": lease.lease_id,
                "epoch": lease.epoch,
                "expires": expires,
            },
        )
        event = OutboxEvent(
            event_id=UUID(str(row["outbox_event_id"])),
            tenant_id=tenant_id,
            event_type=str(row["event_type"]),
            payload=dict(row["payload"]),
            dedupe_key=str(row["dedupe_key"]),
        )
        return ClaimedOutboxEvent(
            event=event,
            claim_id=claim_id,
            worker_id=worker_id,
            lease=lease,
            expires_at=expires,
        )

    def acknowledge(
        self, event_id: UUID, lease_id: UUID, ack: DurablePublishAck
    ) -> None:
        if not ack.stream.strip() or ack.sequence <= 0:
            raise OutboxClaimRejected("invalid durable publish acknowledgement")
        claim = self._connection.execute(
            sa.text(
                "SELECT claim_id,tenant_id FROM event_outbox_claims WHERE outbox_event_id=:event_id "
                "AND lease_id=:lease_id AND status='CLAIMED' "
                "AND claim_expires_at > timezone('utc',clock_timestamp()) FOR UPDATE"
            ),
            {"event_id": event_id, "lease_id": lease_id},
        ).mappings().one_or_none()
        if claim is None:
            raise OutboxClaimRejected("outbox claim is stale or already acknowledged")
        changed = self._connection.execute(
            sa.text(
                "UPDATE event_outbox_claims SET status='PUBLISHED',published_stream=:stream,"
                "published_sequence=:sequence,published_duplicate=:duplicate,"
                "acknowledged_at=timezone('utc',clock_timestamp()) WHERE claim_id=:claim_id"
            ),
            {
                "claim_id": claim["claim_id"],
                "stream": ack.stream,
                "sequence": ack.sequence,
                "duplicate": ack.duplicate,
            },
        ).rowcount
        if changed != 1:
            raise OutboxClaimRejected("outbox claim acknowledgement lost")
        changed = self._connection.execute(
            sa.text(
                "UPDATE outbox_events SET status='dispatched' WHERE outbox_event_id=:event_id "
                "AND tenant_id=:tenant_id AND status='pending'"
            ),
            {"event_id": event_id, "tenant_id": claim["tenant_id"]},
        ).rowcount
        if changed != 1:
            raise OutboxClaimRejected("outbox event is not pending")

    def fail(self, claimed: ClaimedOutboxEvent, *, error_code: str) -> None:
        if not error_code.strip():
            raise OutboxClaimRejected("failure code is required")
        changed = self._connection.execute(
            sa.text(
                "UPDATE event_outbox_claims SET status='FAILED',failed_at=timezone('utc',clock_timestamp()) "
                "WHERE claim_id=:claim_id AND tenant_id=:tenant_id AND worker_id=:worker_id "
                "AND lease_id=:lease_id AND lease_epoch=:epoch AND status='CLAIMED'"
            ),
            {
                "claim_id": claimed.claim_id,
                "tenant_id": claimed.event.tenant_id,
                "worker_id": claimed.worker_id,
                "lease_id": claimed.lease.lease_id,
                "epoch": claimed.lease.epoch,
            },
        ).rowcount
        if changed != 1:
            raise OutboxClaimRejected("outbox failure claim is stale")


class NatsOutboxWorker:
    """One-shot worker; process supervision owns retry/backoff and transactions."""

    def __init__(
        self,
        *,
        store: PostgresOutboxStore,
        publisher: JetStreamPublisher,
        worker_id: UUID,
    ) -> None:
        self._store = store
        self._adapter = PostgresOutboxNatsAdapter(store=store, publisher=publisher)
        self._worker_id = worker_id

    def process_once(
        self, *, tenant_id: UUID, lease: OutboxLease
    ) -> DurablePublishAck | None:
        claimed = self._store.claim_next(
            tenant_id=tenant_id, worker_id=self._worker_id, lease=lease
        )
        if claimed is None:
            return None
        try:
            return self._adapter.dispatch(claimed.event, lease)
        except OutboxPublishRejected:
            # A caller transaction may retain the failed claim for audit and
            # commit it; no local retry queue is created here.
            self._store.fail(claimed, error_code="NATS_PUBLISH_REJECTED")
            raise


__all__ = [
    "ClaimedOutboxEvent",
    "NatsOutboxWorker",
    "OutboxClaimRejected",
    "PostgresOutboxStore",
]
