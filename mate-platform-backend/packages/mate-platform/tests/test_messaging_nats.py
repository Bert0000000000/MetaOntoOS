"""Contract tests for the cross-process Runtime event boundary.

These tests intentionally exercise the adapter through a durable-store seam.  A
test double is only the database boundary; no in-memory outbox is allowed by the
production adapter.  The real implementation is expected to supply a
PostgreSQL-backed claim/ack store and a NATS JetStream publisher that returns a
durable publish acknowledgement.
"""

from __future__ import annotations

import sys
from collections.abc import Mapping
from dataclasses import dataclass
from pathlib import Path
from uuid import UUID

import pytest

PACKAGE_SOURCE = Path(__file__).resolve().parents[1] / "src"
if str(PACKAGE_SOURCE) not in sys.path:
    sys.path.insert(0, str(PACKAGE_SOURCE))

from mate_platform.messaging.nats import (
    DurablePublishAck,
    NatsDelivery,
    NatsEventDeliveryGuard,
    NatsPyJetStreamPublisher,
    OutboxEvent,
    OutboxLease,
    OutboxPublishRejected,
    OutOfOrderDelivery,
    PostgresOutboxNatsAdapter,
)

TENANT = UUID("00000000-0000-0000-0000-000000000101")
OTHER_TENANT = UUID("00000000-0000-0000-0000-000000000102")
EVENT = UUID("00000000-0000-0000-0000-000000000103")
LEASE = UUID("00000000-0000-0000-0000-000000000104")


@dataclass
class RecordingPublisher:
    ack: object
    calls: list[tuple[str, bytes, Mapping[str, str]]]

    def publish_with_ack(
        self, subject: str, payload: bytes, *, headers: Mapping[str, str]
    ) -> object:
        self.calls.append((subject, payload, headers))
        return self.ack


@dataclass
class RecordingStore:
    acked: list[tuple[UUID, UUID, DurablePublishAck]]

    def acknowledge(
        self, event_id: UUID, lease_id: UUID, ack: DurablePublishAck
    ) -> None:
        self.acked.append((event_id, lease_id, ack))


@dataclass
class RecordingCursor:
    result: object
    calls: list[NatsDelivery]

    def record(self, delivery: NatsDelivery) -> bool:
        self.calls.append(delivery)
        if isinstance(self.result, Exception):
            raise self.result
        return bool(self.result)


def _event(*, tenant_id: UUID = TENANT) -> OutboxEvent:
    return OutboxEvent(
        event_id=EVENT,
        tenant_id=tenant_id,
        event_type="runtime.authority.changed.v1",
        payload={"resource_table": "employee_runs", "resource_id": str(EVENT)},
        dedupe_key="runtime:employee_runs:event-1",
    )


def _lease(*, tenant_id: UUID = TENANT) -> OutboxLease:
    return OutboxLease(lease_id=LEASE, tenant_id=tenant_id, epoch=7)


def test_dispatch_requires_a_durable_jetstream_ack_before_store_acknowledgement() -> None:
    store = RecordingStore([])
    publisher = RecordingPublisher(
        DurablePublishAck(stream="runtime-events", sequence=13, duplicate=False), []
    )
    adapter = PostgresOutboxNatsAdapter(store=store, publisher=publisher)

    adapter.dispatch(_event(), _lease())

    assert len(publisher.calls) == 1
    assert publisher.calls[0][0] == "runtime.authority.changed.v1"
    assert publisher.calls[0][2] == {
        "x-metaplatform-tenant-id": str(TENANT),
        "x-metaplatform-event-id": str(EVENT),
        "x-metaplatform-dedupe-key": "runtime:employee_runs:event-1",
        "Nats-Msg-Id": "runtime:employee_runs:event-1",
        "x-metaplatform-lease-id": str(LEASE),
        "x-metaplatform-lease-epoch": "7",
    }
    assert store.acked == [(EVENT, LEASE, publisher.ack)]


def test_nats_py_publisher_maps_real_puback_and_sets_jetstream_dedupe_header() -> None:
    """The pinned nats-py boundary must expose our durable ack contract."""

    class PubAck:
        stream = "runtime-events"
        seq = 19
        duplicate = False

    class JetStream:
        async def publish(self, subject, payload, *, timeout, stream, headers):
            assert subject == "runtime.authority.changed.v1"
            assert payload == b"{}"
            assert timeout == 1.5
            assert stream == "runtime-events"
            assert headers["Nats-Msg-Id"] == "runtime:employee_runs:event-1"
            return PubAck()

    class Client:
        async def connect(self, *, servers, name):
            assert servers == ["nats://127.0.0.1:4222"]
            assert name == "runtime-outbox"

        def jetstream(self):
            return JetStream()

        async def drain(self):
            return None

    publisher = NatsPyJetStreamPublisher(
        servers=["nats://127.0.0.1:4222"],
        stream="runtime-events",
        timeout=1.5,
        name="runtime-outbox",
        client_factory=Client,
    )
    try:
        ack = publisher.publish_with_ack(
            "runtime.authority.changed.v1",
            b"{}",
            headers={"x-metaplatform-dedupe-key": "runtime:employee_runs:event-1"},
        )
    finally:
        publisher.close()

    assert ack == DurablePublishAck(
        stream="runtime-events", sequence=19, duplicate=False
    )


def test_dispatch_accepts_broker_duplicate_as_replay_but_acknowledges_once() -> None:
    store = RecordingStore([])
    publisher = RecordingPublisher(
        DurablePublishAck(stream="runtime-events", sequence=13, duplicate=True), []
    )
    adapter = PostgresOutboxNatsAdapter(store=store, publisher=publisher)

    adapter.dispatch(_event(), _lease())

    assert len(store.acked) == 1
    assert store.acked[0][2].duplicate is True


def test_dispatch_fails_closed_without_durable_ack_and_does_not_touch_store() -> None:
    store = RecordingStore([])
    publisher = RecordingPublisher(None, [])
    adapter = PostgresOutboxNatsAdapter(store=store, publisher=publisher)

    with pytest.raises(OutboxPublishRejected, match="durable"):
        adapter.dispatch(_event(), _lease())

    assert store.acked == []


def test_dispatch_rejects_cross_tenant_lease_before_publishing() -> None:
    store = RecordingStore([])
    publisher = RecordingPublisher(
        DurablePublishAck(stream="runtime-events", sequence=1, duplicate=False), []
    )
    adapter = PostgresOutboxNatsAdapter(store=store, publisher=publisher)

    with pytest.raises(OutboxPublishRejected, match="tenant"):
        adapter.dispatch(_event(), _lease(tenant_id=OTHER_TENANT))

    assert publisher.calls == []
    assert store.acked == []


def test_dispatch_rejects_invalid_lease_epoch_and_empty_payload() -> None:
    store = RecordingStore([])
    publisher = RecordingPublisher(
        DurablePublishAck(stream="runtime-events", sequence=1, duplicate=False), []
    )
    adapter = PostgresOutboxNatsAdapter(store=store, publisher=publisher)

    with pytest.raises(OutboxPublishRejected, match="epoch"):
        adapter.dispatch(_event(), OutboxLease(LEASE, TENANT, epoch=0))
    with pytest.raises(OutboxPublishRejected, match="payload"):
        adapter.dispatch(
            OutboxEvent(EVENT, TENANT, "runtime.authority.changed.v1", {}, "dedupe"),
            _lease(),
        )

    assert publisher.calls == []
    assert store.acked == []


def test_delivery_guard_fails_closed_on_out_of_order_sequence() -> None:
    cursor = RecordingCursor(OutOfOrderDelivery("sequence gap"), [])
    guard = NatsEventDeliveryGuard(cursor=cursor)
    delivery = NatsDelivery(EVENT, TENANT, "runtime-events", 9, "dedupe-9")

    with pytest.raises(OutOfOrderDelivery, match="gap"):
        guard.accept(delivery, tenant_id=TENANT)

    assert cursor.calls == [delivery]


def test_delivery_guard_treats_durable_duplicate_as_replay_without_side_effect() -> None:
    cursor = RecordingCursor(False, [])
    guard = NatsEventDeliveryGuard(cursor=cursor)
    delivery = NatsDelivery(EVENT, TENANT, "runtime-events", 8, "dedupe-8")

    assert guard.accept(delivery, tenant_id=TENANT) is False
    assert cursor.calls == [delivery]


def test_delivery_guard_rejects_cross_tenant_delivery_before_cursor_write() -> None:
    cursor = RecordingCursor(True, [])
    guard = NatsEventDeliveryGuard(cursor=cursor)
    delivery = NatsDelivery(EVENT, OTHER_TENANT, "runtime-events", 1, "dedupe")

    with pytest.raises(OutboxPublishRejected, match="tenant"):
        guard.accept(delivery, tenant_id=TENANT)

    assert cursor.calls == []
