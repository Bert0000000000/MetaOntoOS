"""Lease- and policy-fenced DLQ replay operations."""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any
from uuid import UUID, uuid4

import sqlalchemy as sa


class ReplayRejected(RuntimeError):
    """A replay request failed closed before a new broker publication."""


@dataclass(frozen=True, slots=True)
class ReplayRequest:
    dlq_event_id: UUID
    tenant_id: UUID
    idempotency_key: str
    expected_policy_watermark: str
    current_policy_watermark: str
    lease_id: UUID | None
    lease_epoch: int | None

    def validate(self) -> None:
        if not self.idempotency_key.strip():
            raise ReplayRejected("replay idempotency key is required")
        if not self.expected_policy_watermark.strip() or not self.current_policy_watermark.strip():
            raise ReplayRejected("policy watermark is required")
        if self.expected_policy_watermark != self.current_policy_watermark:
            raise ReplayRejected("policy watermark is stale")
        if self.lease_id is None or self.lease_epoch is None or self.lease_epoch <= 0:
            raise ReplayRejected("replay requires a current lease")


@dataclass(frozen=True, slots=True)
class ReplayAttempt:
    replay_attempt_id: UUID
    dlq_event_id: UUID
    tenant_id: UUID
    idempotency_key: str
    lease_id: UUID
    lease_epoch: int
    status: str


class PersistentReplayCoordinator:
    """Validate replay intent before delegating to a durable SQL store."""

    def __init__(self, *, inbox: Any) -> None:
        self._store = inbox

    def request(self, request: ReplayRequest) -> ReplayAttempt:
        request.validate()
        method = getattr(self._store, "request_replay", None)
        if method is None:
            raise ReplayRejected("durable replay store is not wired")
        return method(request)


class PostgresReplayStore:
    """PostgreSQL implementation of idempotent DLQ replay state."""

    def __init__(self, connection: Any) -> None:
        self._connection = connection

    def request_replay(self, request: ReplayRequest) -> ReplayAttempt:
        request.validate()
        existing = self._connection.execute(
            sa.text(
                "SELECT replay_attempt_id,dlq_event_id,tenant_id,idempotency_key,lease_id,"
                "lease_epoch,status FROM event_replay_attempts WHERE tenant_id=:tenant_id "
                "AND idempotency_key=:key FOR UPDATE"
            ),
            {"tenant_id": request.tenant_id, "key": request.idempotency_key},
        ).mappings().one_or_none()
        if existing is not None:
            if UUID(str(existing["dlq_event_id"])) != request.dlq_event_id:
                raise ReplayRejected("idempotency key belongs to another DLQ event")
            if UUID(str(existing["lease_id"])) != request.lease_id or int(existing["lease_epoch"]) != request.lease_epoch:
                raise ReplayRejected("replay lease does not match the original attempt")
            return _attempt(existing)

        dlq = self._connection.execute(
            sa.text(
                "SELECT status FROM event_dead_letter_queue WHERE tenant_id=:tenant_id "
                "AND dlq_event_id=:dlq_event_id FOR UPDATE"
            ),
            {"tenant_id": request.tenant_id, "dlq_event_id": request.dlq_event_id},
        ).mappings().one_or_none()
        if dlq is None:
            raise ReplayRejected("DLQ event is not visible in this tenant")
        if str(dlq["status"]) == "ACKNOWLEDGED":
            raise ReplayRejected("DLQ event is already acknowledged")

        attempt_id = uuid4()
        self._connection.execute(
            sa.text(
                "INSERT INTO event_replay_attempts "
                "(replay_attempt_id,tenant_id,dlq_event_id,idempotency_key,lease_id,lease_epoch,"
                "expected_policy_watermark) VALUES "
                "(:attempt_id,:tenant_id,:dlq_id,:key,:lease_id,:epoch,:policy)"
            ),
            {
                "attempt_id": attempt_id,
                "tenant_id": request.tenant_id,
                "dlq_id": request.dlq_event_id,
                "key": request.idempotency_key,
                "lease_id": request.lease_id,
                "epoch": request.lease_epoch,
                "policy": request.expected_policy_watermark,
            },
        )
        self._connection.execute(
            sa.text(
                "UPDATE event_dead_letter_queue SET status='REPLAY_REQUESTED', "
                "replay_count=replay_count+1,last_replay_id=:attempt_id "
                "WHERE tenant_id=:tenant_id AND dlq_event_id=:dlq_id"
            ),
            {
                "attempt_id": attempt_id,
                "tenant_id": request.tenant_id,
                "dlq_id": request.dlq_event_id,
            },
        )
        return ReplayAttempt(
            replay_attempt_id=attempt_id,
            dlq_event_id=request.dlq_event_id,
            tenant_id=request.tenant_id,
            idempotency_key=request.idempotency_key,
            lease_id=request.lease_id,
            lease_epoch=request.lease_epoch,
            status="REQUESTED",
        )

    def mark_published(
        self, attempt: ReplayAttempt, *, result_event_id: UUID
    ) -> None:
        changed = self._connection.execute(
            sa.text(
                "UPDATE event_replay_attempts SET status='SUCCEEDED',result_event_id=:event_id,"
                "completed_at=timezone('utc',clock_timestamp()) WHERE tenant_id=:tenant_id "
                "AND replay_attempt_id=:attempt_id AND lease_id=:lease_id AND lease_epoch=:epoch "
                "AND status IN ('REQUESTED','PUBLISHED')"
            ),
            {
                "event_id": result_event_id,
                "tenant_id": attempt.tenant_id,
                "attempt_id": attempt.replay_attempt_id,
                "lease_id": attempt.lease_id,
                "epoch": attempt.lease_epoch,
            },
        ).rowcount
        if changed != 1:
            raise ReplayRejected("replay attempt is stale")
        self._connection.execute(
            sa.text(
                "UPDATE event_dead_letter_queue SET status='REPLAYED',replayed_at=timezone('utc',clock_timestamp()) "
                "WHERE tenant_id=:tenant_id AND dlq_event_id=:dlq_id AND last_replay_id=:attempt_id"
            ),
            {
                "tenant_id": attempt.tenant_id,
                "dlq_id": attempt.dlq_event_id,
                "attempt_id": attempt.replay_attempt_id,
            },
        )

    def acknowledge_dlq(self, attempt: ReplayAttempt) -> None:
        changed = self._connection.execute(
            sa.text(
                "UPDATE event_dead_letter_queue SET status='ACKNOWLEDGED', "
                "acknowledged_at=timezone('utc',clock_timestamp()) WHERE tenant_id=:tenant_id "
                "AND dlq_event_id=:dlq_id AND last_replay_id=:attempt_id AND status='REPLAYED'"
            ),
            {
                "tenant_id": attempt.tenant_id,
                "dlq_id": attempt.dlq_event_id,
                "attempt_id": attempt.replay_attempt_id,
            },
        ).rowcount
        if changed != 1:
            raise ReplayRejected("DLQ acknowledgement requires the current replay")


def _attempt(row: Any) -> ReplayAttempt:
    return ReplayAttempt(
        replay_attempt_id=UUID(str(row["replay_attempt_id"])),
        dlq_event_id=UUID(str(row["dlq_event_id"])),
        tenant_id=UUID(str(row["tenant_id"])),
        idempotency_key=str(row["idempotency_key"]),
        lease_id=UUID(str(row["lease_id"])),
        lease_epoch=int(row["lease_epoch"]),
        status=str(row["status"]),
    )


__all__ = [
    "PersistentReplayCoordinator",
    "PostgresReplayStore",
    "ReplayAttempt",
    "ReplayRejected",
    "ReplayRequest",
]
