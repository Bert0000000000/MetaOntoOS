"""PostgreSQL-backed Inbox and consumer cursor boundaries.

The process keeps no event state.  Every claim, dedupe decision and cursor
advance is made by PostgreSQL in the caller's transaction.  The broker is not
an authorization source and an event body never widens the tenant context.
"""

from __future__ import annotations

from collections.abc import Callable, Mapping
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from enum import StrEnum
from typing import Any, Protocol
from uuid import UUID, uuid4

import sqlalchemy as sa

from .nats import NatsDelivery, OutOfOrderDelivery


class InboxError(RuntimeError):
    """Base for fail-closed Inbox errors."""


class InboxConflict(InboxError):
    """An event or dedupe key already belongs to a different immutable event."""


class InboxClaimRejected(InboxError):
    """A claim is stale, cross-tenant, or has already been acknowledged."""


class InboxStatus(StrEnum):
    PENDING = "PENDING"
    CLAIMED = "CLAIMED"
    SUCCEEDED = "SUCCEEDED"
    RETRYABLE = "RETRYABLE"
    POISON = "POISON"
    FAILED = "FAILED"


@dataclass(frozen=True, slots=True)
class InboxEvent:
    event_id: UUID
    tenant_id: UUID
    event_type: str
    payload: Mapping[str, object]
    dedupe_key: str
    stream: str
    sequence: int
    causation_id: UUID | None = None
    correlation_id: UUID | None = None
    run_id: UUID | None = None
    lease_id: UUID | None = None
    lease_epoch: int | None = None
    policy_watermark: str | None = None
    relationship_watermark: str | None = None
    revocation_watermark: str | None = None

    def validate(self) -> None:
        if not self.event_type.strip() or not self.dedupe_key.strip():
            raise InboxError("event type and dedupe key are required")
        if not self.stream.strip() or self.sequence <= 0:
            raise InboxError("event stream and positive sequence are required")
        if not self.payload:
            raise InboxError("event payload must not be empty")
        if self.lease_epoch is not None and self.lease_epoch <= 0:
            raise InboxError("event lease epoch must be positive")


@dataclass(frozen=True, slots=True)
class InboxClaim:
    claim_id: UUID
    event: InboxEvent | None = None
    event_id: UUID | None = None
    tenant_id: UUID | None = None
    consumer: str = ""
    worker_id: UUID | None = None
    lease_id: UUID | None = None
    lease_epoch: int | None = None
    status: InboxStatus = InboxStatus.CLAIMED


class PersistentInbox(Protocol):
    def record(self, event: InboxEvent) -> bool:
        """Insert an event, returning false for an exact durable duplicate."""

    def claim(
        self,
        *,
        tenant_id: UUID,
        consumer: str,
        worker_id: UUID,
    ) -> InboxClaim | None:
        """Claim the next event using a row lock and durable claim identity."""

    def acknowledge(self, claim: InboxClaim) -> None:
        """Acknowledge only the exact claim that ran the handler."""


class PostgresDeliveryCursor:
    """SQL cursor implementing the NATS delivery guard's durable protocol."""

    def __init__(self, connection: Any, *, consumer: str) -> None:
        if not consumer.strip():
            raise ValueError("consumer is required")
        self._connection = connection
        self._consumer = consumer

    def record(self, delivery: NatsDelivery) -> bool:
        if delivery.sequence <= 0 or not delivery.stream.strip():
            raise OutOfOrderDelivery("invalid delivery sequence")
        row = self._connection.execute(
            sa.text(
                "SELECT last_sequence, last_event_id "
                "FROM event_consumer_cursors "
                "WHERE tenant_id=:tenant_id AND stream=:stream AND consumer=:consumer "
                "FOR UPDATE"
            ),
            {
                "tenant_id": delivery.tenant_id,
                "stream": delivery.stream,
                "consumer": self._consumer,
            },
        ).mappings().one_or_none()
        if row is None:
            if delivery.sequence != 1:
                raise OutOfOrderDelivery("delivery cursor has a sequence gap")
            self._connection.execute(
                sa.text(
                    "INSERT INTO event_consumer_cursors "
                    "(tenant_id,stream,consumer,last_sequence,last_event_id) "
                    "VALUES (:tenant_id,:stream,:consumer,:sequence,:event_id)"
                ),
                {
                    "tenant_id": delivery.tenant_id,
                    "stream": delivery.stream,
                    "consumer": self._consumer,
                    "sequence": delivery.sequence,
                    "event_id": delivery.event_id,
                },
            )
            return True

        current = int(row["last_sequence"])
        current_event = row["last_event_id"]
        if delivery.sequence <= current:
            if delivery.sequence == current and current_event == delivery.event_id:
                return False
            raise OutOfOrderDelivery("delivery cursor received an ambiguous replay")
        if delivery.sequence != current + 1:
            raise OutOfOrderDelivery("delivery cursor has a sequence gap")
        self._connection.execute(
            sa.text(
                "UPDATE event_consumer_cursors SET last_sequence=:sequence, "
                "last_event_id=:event_id, updated_at=timezone('utc',clock_timestamp()) "
                "WHERE tenant_id=:tenant_id AND stream=:stream AND consumer=:consumer"
            ),
            {
                "tenant_id": delivery.tenant_id,
                "stream": delivery.stream,
                "consumer": self._consumer,
                "sequence": delivery.sequence,
                "event_id": delivery.event_id,
            },
        )
        return True


class PostgresInboxStore:
    """Claim/ack/DLQ operations over the 0012 schema."""

    def __init__(self, connection: Any) -> None:
        self._connection = connection

    def record(self, event: InboxEvent) -> bool:
        event.validate()
        inserted = self._connection.execute(
            sa.text(
                "INSERT INTO event_inbox "
                "(inbox_event_id,tenant_id,event_id,event_type,payload,dedupe_key,stream,"
                "stream_sequence,causation_id,correlation_id,run_id,lease_id,lease_epoch,"
                "policy_watermark,relationship_watermark,revocation_watermark) "
                "VALUES (:inbox_id,:tenant_id,:event_id,:event_type,:payload,:dedupe_key,:stream,"
                ":sequence,:causation_id,:correlation_id,:run_id,:lease_id,:lease_epoch,"
                ":policy,:relationship,:revocation) ON CONFLICT DO NOTHING "
                "RETURNING inbox_event_id"
            ),
            {
                "inbox_id": uuid4(),
                "tenant_id": event.tenant_id,
                "event_id": event.event_id,
                "event_type": event.event_type,
                "payload": dict(event.payload),
                "dedupe_key": event.dedupe_key,
                "stream": event.stream,
                "sequence": event.sequence,
                "causation_id": event.causation_id,
                "correlation_id": event.correlation_id,
                "run_id": event.run_id,
                "lease_id": event.lease_id,
                "lease_epoch": event.lease_epoch,
                "policy": event.policy_watermark,
                "relationship": event.relationship_watermark,
                "revocation": event.revocation_watermark,
            },
        ).scalar_one_or_none()
        if inserted is not None:
            return True
        existing = self._connection.execute(
            sa.text(
                "SELECT event_id,payload,dedupe_key FROM event_inbox "
                "WHERE tenant_id=:tenant_id AND (event_id=:event_id OR dedupe_key=:dedupe_key)"
            ),
            {
                "tenant_id": event.tenant_id,
                "event_id": event.event_id,
                "dedupe_key": event.dedupe_key,
            },
        ).mappings().one_or_none()
        if existing is None:
            raise InboxConflict("event insert conflicted without a visible row")
        if UUID(str(existing["event_id"])) != event.event_id:
            raise InboxConflict("dedupe key belongs to another event")
        if dict(existing["payload"]) != dict(event.payload) or existing["dedupe_key"] != event.dedupe_key:
            raise InboxConflict("duplicate event payload is not immutable-equal")
        return False

    def claim(
        self,
        *,
        tenant_id: UUID,
        consumer: str,
        worker_id: UUID,
        event_id: UUID | None = None,
        lease_id: UUID | None = None,
        lease_epoch: int | None = None,
        claim_ttl: timedelta = timedelta(minutes=2),
    ) -> InboxClaim | None:
        if not consumer.strip() or claim_ttl <= timedelta(0):
            raise InboxError("consumer and positive claim TTL are required")
        if lease_epoch is not None and lease_epoch <= 0:
            raise InboxError("lease epoch must be positive")
        claim_id = uuid4()
        row = self._connection.execute(
            sa.text(
                "SELECT inbox_event_id,event_id,event_type,payload,dedupe_key,stream,stream_sequence,"
                "causation_id,correlation_id,run_id,lease_id,lease_epoch,policy_watermark,"
                "relationship_watermark,revocation_watermark "
                "FROM event_inbox WHERE tenant_id=:tenant_id "
                "AND status IN ('PENDING','RETRYABLE') "
                "AND (:event_id IS NULL OR event_id=:event_id) "
                "AND available_at <= timezone('utc',clock_timestamp()) "
                "AND (claim_expires_at IS NULL OR claim_expires_at <= timezone('utc',clock_timestamp())) "
                "ORDER BY stream,stream_sequence,inbox_event_id FOR UPDATE SKIP LOCKED LIMIT 1"
            ),
            {"tenant_id": tenant_id, "event_id": event_id},
        ).mappings().one_or_none()
        if row is None:
            return None
        expires = datetime.now(UTC) + claim_ttl
        updated = self._connection.execute(
            sa.text(
                "UPDATE event_inbox SET status='CLAIMED', claimed_by=:worker_id, claim_id=:claim_id, "
                "claim_epoch=:claim_epoch, claim_expires_at=:expires, attempt_count=attempt_count+1, "
                "updated_at=timezone('utc',clock_timestamp()) WHERE tenant_id=:tenant_id "
                "AND inbox_event_id=:inbox_id AND status IN ('PENDING','RETRYABLE')"
            ),
            {
                "tenant_id": tenant_id,
                "inbox_id": row["inbox_event_id"],
                "worker_id": worker_id,
                "claim_id": claim_id,
                "claim_epoch": lease_epoch,
                "expires": expires,
            },
        ).rowcount
        if updated != 1:
            raise InboxClaimRejected("Inbox claim lost its row lock")
        event = InboxEvent(
            event_id=UUID(str(row["event_id"])),
            tenant_id=tenant_id,
            event_type=str(row["event_type"]),
            payload=dict(row["payload"]),
            dedupe_key=str(row["dedupe_key"]),
            stream=str(row["stream"]),
            sequence=int(row["stream_sequence"]),
            causation_id=_uuid_or_none(row["causation_id"]),
            correlation_id=_uuid_or_none(row["correlation_id"]),
            run_id=_uuid_or_none(row["run_id"]),
            lease_id=_uuid_or_none(row["lease_id"]),
            lease_epoch=row["lease_epoch"],
            policy_watermark=row["policy_watermark"],
            relationship_watermark=row["relationship_watermark"],
            revocation_watermark=row["revocation_watermark"],
        )
        return InboxClaim(
            claim_id=claim_id,
            event=event,
            event_id=event.event_id,
            tenant_id=tenant_id,
            consumer=consumer,
            worker_id=worker_id,
            lease_id=lease_id,
            lease_epoch=lease_epoch,
        )

    def claim_event(
        self,
        *,
        event_id: UUID,
        tenant_id: UUID,
        consumer: str,
        worker_id: UUID,
        lease_id: UUID | None = None,
        lease_epoch: int | None = None,
        claim_ttl: timedelta = timedelta(minutes=2),
    ) -> InboxClaim | None:
        return self.claim(
            tenant_id=tenant_id,
            consumer=consumer,
            worker_id=worker_id,
            event_id=event_id,
            lease_id=lease_id,
            lease_epoch=lease_epoch,
            claim_ttl=claim_ttl,
        )

    def is_succeeded(self, *, event_id: UUID, tenant_id: UUID) -> bool:
        value = self._connection.execute(
            sa.text(
                "SELECT status FROM event_inbox WHERE tenant_id=:tenant_id AND event_id=:event_id"
            ),
            {"tenant_id": tenant_id, "event_id": event_id},
        ).scalar_one_or_none()
        return value == InboxStatus.SUCCEEDED.value

    def acknowledge(self, claim: InboxClaim) -> None:
        if claim.event_id is None or claim.tenant_id is None or claim.worker_id is None:
            raise InboxClaimRejected("incomplete Inbox claim")
        changed = self._connection.execute(
            sa.text(
                "UPDATE event_inbox SET status='SUCCEEDED', processed_at=timezone('utc',clock_timestamp()), "
                "updated_at=timezone('utc',clock_timestamp()), claimed_by=NULL, claim_id=NULL, "
                "claim_epoch=NULL, claim_expires_at=NULL WHERE tenant_id=:tenant_id "
                "AND event_id=:event_id AND claim_id=:claim_id AND claimed_by=:worker_id AND status='CLAIMED'"
            ),
            {
                "tenant_id": claim.tenant_id,
                "event_id": claim.event_id,
                "claim_id": claim.claim_id,
                "worker_id": claim.worker_id,
            },
        ).rowcount
        if changed != 1:
            raise InboxClaimRejected("Inbox claim is stale or already acknowledged")

    def retry(self, claim: InboxClaim, *, error_code: str, retry_at: datetime) -> None:
        self._finish_claim(claim, "RETRYABLE", error_code=error_code, retry_at=retry_at)

    def move_to_dlq(
        self,
        claim: InboxClaim,
        *,
        failure_code: str,
        redacted_payload: Mapping[str, object],
        diagnostic_metadata: Mapping[str, object],
    ) -> UUID:
        if not failure_code.strip() or not redacted_payload:
            raise InboxError("DLQ requires redacted payload and failure code")
        if any(_looks_sensitive(str(key)) for key in diagnostic_metadata) or any(
            _looks_sensitive(str(key)) for key in redacted_payload
        ):
            raise InboxError("DLQ metadata contains a sensitive field")
        if claim.event_id is None or claim.tenant_id is None or claim.worker_id is None:
            raise InboxClaimRejected("incomplete Inbox claim")
        row = self._connection.execute(
            sa.text(
                "SELECT inbox_event_id,event_id,event_type,attempt_count FROM event_inbox "
                "WHERE tenant_id=:tenant_id AND event_id=:event_id AND claim_id=:claim_id "
                "AND claimed_by=:worker_id AND status='CLAIMED' FOR UPDATE"
            ),
            {
                "tenant_id": claim.tenant_id,
                "event_id": claim.event_id,
                "claim_id": claim.claim_id,
                "worker_id": claim.worker_id,
            },
        ).mappings().one_or_none()
        if row is None:
            raise InboxClaimRejected("Inbox claim is stale")

        dlq_id = uuid4()
        self._connection.execute(
            sa.text(
                "INSERT INTO event_dead_letter_queue "
                "(dlq_event_id,tenant_id,inbox_event_id,event_id,event_type,redacted_payload,"
                "failure_code,diagnostic_metadata,attempt_count) VALUES "
                "(:dlq_id,:tenant_id,:inbox_id,:event_id,:event_type,:payload,:failure,:metadata,:attempts)"
            ),
            {
                "dlq_id": dlq_id,
                "tenant_id": claim.tenant_id,
                "inbox_id": row["inbox_event_id"],
                "event_id": row["event_id"],
                "event_type": row["event_type"],
                "payload": dict(redacted_payload),
                "failure": failure_code,
                "metadata": dict(diagnostic_metadata),
                "attempts": row["attempt_count"],
            },
        )
        self._finish_claim(claim, "POISON", error_code=failure_code)
        return dlq_id

    def _finish_claim(
        self,
        claim: InboxClaim,
        status: str,
        *,
        error_code: str,
        retry_at: datetime | None = None,
    ) -> None:
        if claim.event_id is None or claim.tenant_id is None or claim.worker_id is None:
            raise InboxClaimRejected("incomplete Inbox claim")
        changed = self._connection.execute(
            sa.text(
                "UPDATE event_inbox SET status=:status,last_error_code=:error_code,"
                "available_at=COALESCE(:retry_at,available_at),updated_at=timezone('utc',clock_timestamp()),"
                "claimed_by=NULL,claim_id=NULL,claim_epoch=NULL,claim_expires_at=NULL "
                "WHERE tenant_id=:tenant_id AND event_id=:event_id AND claim_id=:claim_id "
                "AND claimed_by=:worker_id AND status='CLAIMED'"
            ),
            {
                "status": status,
                "error_code": error_code,
                "retry_at": retry_at,
                "tenant_id": claim.tenant_id,
                "event_id": claim.event_id,
                "claim_id": claim.claim_id,
                "worker_id": claim.worker_id,
            },
        ).rowcount
        if changed != 1:
            raise InboxClaimRejected("Inbox claim is stale")


class NatsInboxWorker:
    """One-event Inbox worker with cursor advancement after business success."""

    def __init__(
        self,
        *,
        store: PostgresInboxStore,
        cursor: PostgresDeliveryCursor,
        consumer: str,
        worker_id: UUID,
        handler: Callable[[InboxEvent], None],
    ) -> None:
        if not consumer.strip():
            raise ValueError("consumer is required")
        self._store = store
        self._cursor = cursor
        self._consumer = consumer
        self._worker_id = worker_id
        self._handler = handler

    def consume_once(self, event: InboxEvent) -> bool:
        event.validate()
        self._store.record(event)
        claim = self._store.claim_event(
            event_id=event.event_id,
            tenant_id=event.tenant_id,
            consumer=self._consumer,
            worker_id=self._worker_id,
        )
        if claim is None:
            # A process may have committed the handler and died before the
            # cursor transaction.  In that case only the cursor is advanced;
            # no handler is run a second time.
            if self._store.is_succeeded(event_id=event.event_id, tenant_id=event.tenant_id):
                accepted = self._cursor.record(
                    NatsDelivery(
                        event_id=event.event_id,
                        tenant_id=event.tenant_id,
                        stream=event.stream,
                        sequence=event.sequence,
                        dedupe_key=event.dedupe_key,
                    )
                )
                return bool(accepted)
            raise InboxClaimRejected("event is already claimed by another worker")
        try:
            self._handler(event)
        except Exception:
            self._store.retry(
                claim,
                error_code="HANDLER_RETRYABLE",
                retry_at=datetime.now(UTC) + timedelta(seconds=5),
            )
            raise
        self._store.acknowledge(claim)
        accepted = self._cursor.record(
            NatsDelivery(
                event_id=event.event_id,
                tenant_id=event.tenant_id,
                stream=event.stream,
                sequence=event.sequence,
                dedupe_key=event.dedupe_key,
            )
        )
        return bool(accepted)


def _uuid_or_none(value: object) -> UUID | None:
    return None if value is None else UUID(str(value))


def _looks_sensitive(key: str) -> bool:
    lowered = key.lower()
    return any(token in lowered for token in ("secret", "token", "password", "api_key", "authorization"))


__all__ = [
    "InboxClaim",
    "InboxClaimRejected",
    "InboxConflict",
    "InboxError",
    "InboxEvent",
    "InboxStatus",
    "NatsInboxWorker",
    "PersistentInbox",
    "PostgresDeliveryCursor",
    "PostgresInboxStore",
]
