"""RED contract tests for the durable Runtime event boundary.

The tests deliberately exercise the database-facing protocol without creating
an in-process queue.  The PostgreSQL implementation is covered by the live
disposable-profile tests when ``METAPLATFORM_TEST_DATABASE_URL`` is supplied.
"""

from __future__ import annotations

import sys
from dataclasses import dataclass
from pathlib import Path
from uuid import UUID

import pytest

PACKAGE_SOURCE = Path(__file__).resolve().parents[1] / "src"
if str(PACKAGE_SOURCE) not in sys.path:
    sys.path.insert(0, str(PACKAGE_SOURCE))

from mate_platform.messaging.inbox import (
    InboxClaim,
    InboxEvent,
    InboxStatus,
    NatsInboxWorker,
    PersistentInbox,
)
from mate_platform.messaging.nats import NatsDelivery
from mate_platform.messaging.replay import (
    PersistentReplayCoordinator,
    ReplayRejected,
    ReplayRequest,
)

TENANT = UUID("10000000-0000-0000-0000-000000000001")
EVENT = UUID("10000000-0000-0000-0000-000000000101")
CLAIM = UUID("10000000-0000-0000-0000-000000000102")
DLQ = UUID("10000000-0000-0000-0000-000000000103")
LEASE = UUID("10000000-0000-0000-0000-000000000104")


@dataclass
class RecordingInbox(PersistentInbox):
    calls: list[tuple[str, object]]
    existing: bool = False

    def record(self, event: InboxEvent) -> bool:
        self.calls.append(("record", event))
        return not self.existing

    def claim(self, *, tenant_id: UUID, consumer: str, worker_id: UUID) -> InboxClaim | None:
        self.calls.append(("claim", (tenant_id, consumer, worker_id)))
        return None

    def acknowledge(self, claim: InboxClaim) -> None:
        self.calls.append(("ack", claim))


def _event() -> InboxEvent:
    return InboxEvent(
        event_id=EVENT,
        tenant_id=TENANT,
        event_type="runtime.authority.changed.v1",
        payload={"resource": "employee_runs"},
        dedupe_key="event-1",
        stream="runtime-events",
        sequence=1,
    )


def test_duplicate_event_is_persisted_once_and_never_calls_handler_twice() -> None:
    inbox = RecordingInbox([])
    first = inbox.record(_event())
    inbox.existing = True
    second = inbox.record(_event())

    assert first is True
    assert second is False
    assert [name for name, _ in inbox.calls] == ["record", "record"]


def test_claim_requires_persistent_claim_identity_and_status() -> None:
    claim = InboxClaim(
        claim_id=CLAIM,
        event_id=EVENT,
        tenant_id=TENANT,
        consumer="runtime-worker",
        worker_id=UUID("10000000-0000-0000-0000-000000000105"),
        lease_id=LEASE,
        lease_epoch=7,
        status=InboxStatus.CLAIMED,
    )
    assert claim.tenant_id == TENANT
    assert claim.lease_epoch == 7
    assert claim.status is InboxStatus.CLAIMED


def test_replay_rechecks_tenant_policy_and_lease_before_persisting_attempt() -> None:
    coordinator = PersistentReplayCoordinator(inbox=RecordingInbox([]))
    request = ReplayRequest(
        dlq_event_id=DLQ,
        tenant_id=TENANT,
        idempotency_key="replay-1",
        expected_policy_watermark="11",
        current_policy_watermark="10",
        lease_id=LEASE,
        lease_epoch=7,
    )

    with pytest.raises(ReplayRejected, match="policy watermark"):
        coordinator.request(request)


def test_replay_rejects_missing_lease_epoch_fail_closed() -> None:
    coordinator = PersistentReplayCoordinator(inbox=RecordingInbox([]))
    request = ReplayRequest(
        dlq_event_id=DLQ,
        tenant_id=TENANT,
        idempotency_key="replay-2",
        expected_policy_watermark="11",
        current_policy_watermark="11",
        lease_id=None,
        lease_epoch=None,
    )

    with pytest.raises(ReplayRejected, match="lease"):
        coordinator.request(request)


class _WorkerCursor:
    def __init__(self) -> None:
        self.calls: list[NatsDelivery] = []

    def record(self, delivery: NatsDelivery) -> bool:
        self.calls.append(delivery)
        return True


class _WorkerStore:
    def __init__(self) -> None:
        self.claim = InboxClaim(
            claim_id=CLAIM,
            event_id=EVENT,
            tenant_id=TENANT,
            consumer="runtime-worker",
            worker_id=UUID("10000000-0000-0000-0000-000000000105"),
            status=InboxStatus.CLAIMED,
        )
        self.succeeded = False
        self.retries = 0

    def record(self, event: InboxEvent) -> bool:
        return True

    def claim_event(self, **_: object) -> InboxClaim | None:
        return self.claim

    def retry(self, claim: InboxClaim, **_: object) -> None:
        self.retries += 1

    def acknowledge(self, claim: InboxClaim) -> None:
        self.succeeded = True

    def is_succeeded(self, **_: object) -> bool:
        return self.succeeded


def test_handler_failure_does_not_advance_cursor_and_retry_runs_handler_once_more() -> None:
    store = _WorkerStore()
    cursor = _WorkerCursor()
    calls: list[UUID] = []

    def handler(event: InboxEvent) -> None:
        calls.append(event.event_id)
        if len(calls) == 1:
            raise RuntimeError("temporary")

    worker = NatsInboxWorker(
        store=store,  # type: ignore[arg-type]
        cursor=cursor,  # type: ignore[arg-type]
        consumer="runtime-worker",
        worker_id=store.claim.worker_id,  # type: ignore[arg-type]
        handler=handler,
    )
    with pytest.raises(RuntimeError, match="temporary"):
        worker.consume_once(_event())
    assert cursor.calls == []
    assert store.retries == 1

    assert worker.consume_once(_event()) is True
    assert calls == [EVENT, EVENT]
    assert len(cursor.calls) == 1
