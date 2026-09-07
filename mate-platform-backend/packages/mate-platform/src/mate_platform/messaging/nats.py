"""NATS boundary for the database-owned Runtime outbox.

The adapter deliberately does not contain a queue, retry buffer, or success
receipt.  A caller must claim an event from the PostgreSQL outbox using its
cross-process lease and must provide a NATS JetStream publisher that returns a
durable publish acknowledgement.  The database store remains the authority
for the acknowledgement transition; a broker duplicate is safe replay, not a
second business event.

The concrete NATS client is kept outside this package.  This makes the
boundary testable without making a broker or a second event authority part of
the Runtime package.  A production wiring layer should adapt ``nats.py``'s
``publish_with_ack`` method to the pinned JetStream client and ``acknowledge``
to an SQL transaction that owns ``outbox_events.status``.
"""

from __future__ import annotations

import asyncio
import threading
from collections.abc import Mapping, Sequence
from concurrent.futures import Future
from dataclasses import dataclass
from typing import Protocol, Self
from uuid import UUID


class OutboxPublishRejected(RuntimeError):
    """An event was rejected before a durable broker acknowledgement."""


class OutOfOrderDelivery(OutboxPublishRejected):
    """A consumer attempted to acknowledge a sequence with a durable gap."""


@dataclass(frozen=True, slots=True)
class OutboxEvent:
    """Immutable data read from ``outbox_events`` by a claiming worker."""

    event_id: UUID
    tenant_id: UUID
    event_type: str
    payload: Mapping[str, object]
    dedupe_key: str


@dataclass(frozen=True, slots=True)
class OutboxLease:
    """Cross-process claim identity supplied by the durable outbox store."""

    lease_id: UUID
    tenant_id: UUID
    epoch: int


@dataclass(frozen=True, slots=True)
class DurablePublishAck:
    """JetStream acknowledgement proving the broker accepted the message."""

    stream: str
    sequence: int
    duplicate: bool


@dataclass(frozen=True, slots=True)
class NatsDelivery:
    """Broker metadata required by a durable Runtime consumer cursor."""

    event_id: UUID
    tenant_id: UUID
    stream: str
    sequence: int
    dedupe_key: str


class DurableDeliveryCursor(Protocol):
    """SQL-backed cursor/dedupe fence for one tenant and stream.

    ``record`` must atomically reject a gap (raise ``OutOfOrderDelivery``),
    return ``False`` for an already recorded event/sequence, and return
    ``True`` only when this delivery became the new committed cursor. It must
    use a tenant-scoped row lock or serializable transaction; an in-process
    integer is not a valid implementation.
    """

    def record(self, delivery: NatsDelivery) -> bool:
        """Record a delivery or reject duplicate/out-of-order input."""


class NatsEventDeliveryGuard:
    """Fail-closed consumer seam for duplicate and out-of-order messages."""

    def __init__(self, *, cursor: DurableDeliveryCursor) -> None:
        self._cursor = cursor

    def accept(self, delivery: NatsDelivery, *, tenant_id: UUID) -> bool:
        if delivery.tenant_id != tenant_id:
            raise OutboxPublishRejected("NATS delivery tenant mismatch")
        if not delivery.stream.strip() or delivery.sequence <= 0:
            raise OutboxPublishRejected("NATS delivery sequence is invalid")
        if not delivery.dedupe_key.strip():
            raise OutboxPublishRejected("NATS delivery dedupe key is required")
        try:
            return bool(self._cursor.record(delivery))
        except OutOfOrderDelivery:
            raise
        except Exception as error:
            raise OutboxPublishRejected(
                "durable delivery cursor rejected the event"
            ) from error


class JetStreamPublisher(Protocol):
    """Minimal pinned NATS adapter; no fire-and-forget publish is accepted."""

    def publish_with_ack(
        self, subject: str, payload: bytes, *, headers: Mapping[str, str]
    ) -> object:
        """Publish and wait for the server's durable acknowledgement."""


class NatsPyJetStreamPublisher:
    """Synchronous durable publisher backed by the pinned ``nats-py`` client.

    The Runtime outbox worker is intentionally synchronous because it owns a
    PostgreSQL transaction around claim and acknowledgement.  ``nats-py`` is
    asynchronous, so this adapter owns one private event loop and keeps the
    NATS connection alive on a dedicated thread.  A publish returns only after
    JetStream has returned ``PubAck``; no local queue or success state is
    introduced.
    """

    def __init__(
        self,
        *,
        servers: Sequence[str] | str,
        stream: str,
        timeout: float = 5.0,
        name: str = "metaplatform-runtime-outbox",
        client_factory: object | None = None,
    ) -> None:
        if isinstance(servers, str):
            servers = [servers]
        self._servers = tuple(server for server in servers if server.strip())
        if not self._servers:
            raise ValueError("at least one NATS server is required")
        if not stream.strip():
            raise ValueError("JetStream stream is required")
        if timeout <= 0:
            raise ValueError("NATS publish timeout must be positive")
        self._stream = stream
        self._timeout = timeout
        self._name = name
        self._client_factory = client_factory or _load_nats_client
        self._loop = asyncio.new_event_loop()
        self._thread = threading.Thread(
            target=self._run_loop,
            name="metaplatform-nats-publisher",
            daemon=True,
        )
        self._closed = False
        self._thread.start()
        try:
            self._submit(self._connect())
        except Exception:
            self.close()
            raise

    def _run_loop(self) -> None:
        asyncio.set_event_loop(self._loop)
        self._loop.run_forever()

    async def _connect(self) -> None:
        client = self._client_factory()
        await client.connect(servers=list(self._servers), name=self._name)
        self._client = client
        self._jetstream = client.jetstream()

    def _submit(self, coroutine: object) -> object:
        if self._closed:
            raise OutboxPublishRejected("NATS publisher is closed")
        future: Future[object] = asyncio.run_coroutine_threadsafe(
            coroutine, self._loop
        )
        try:
            return future.result(timeout=self._timeout + 1.0)
        except Exception as error:
            raise OutboxPublishRejected("NATS JetStream operation failed") from error

    async def _publish(
        self, subject: str, payload: bytes, headers: Mapping[str, str]
    ) -> DurablePublishAck:
        publish_headers = dict(headers)
        dedupe_key = publish_headers.get("x-metaplatform-dedupe-key")
        event_id = publish_headers.get("x-metaplatform-event-id")
        if "Nats-Msg-Id" not in publish_headers:
            if not dedupe_key and not event_id:
                raise OutboxPublishRejected("NATS dedupe identity is required")
            publish_headers["Nats-Msg-Id"] = dedupe_key or event_id or ""
        raw_ack = await self._jetstream.publish(
            subject,
            payload,
            timeout=self._timeout,
            stream=self._stream,
            headers=publish_headers,
        )
        stream = str(getattr(raw_ack, "stream", ""))
        sequence = int(getattr(raw_ack, "seq", 0))
        if not stream or sequence <= 0:
            raise OutboxPublishRejected("NATS JetStream returned an invalid PubAck")
        return DurablePublishAck(
            stream=stream,
            sequence=sequence,
            duplicate=bool(getattr(raw_ack, "duplicate", False)),
        )

    def publish_with_ack(
        self, subject: str, payload: bytes, *, headers: Mapping[str, str]
    ) -> DurablePublishAck:
        """Publish to the configured stream and wait for a real ``PubAck``."""

        if not subject.strip() or not payload:
            raise OutboxPublishRejected("NATS subject and payload are required")
        try:
            return self._submit(self._publish(subject, payload, headers))  # type: ignore[return-value]
        except OutboxPublishRejected:
            raise
        except Exception as error:
            raise OutboxPublishRejected("NATS durable publish failed") from error

    async def _drain(self) -> None:
        client = getattr(self, "_client", None)
        if client is not None:
            await client.drain()

    def close(self) -> None:
        if self._closed:
            return
        self._closed = True
        future = asyncio.run_coroutine_threadsafe(self._drain(), self._loop)
        try:
            future.result(timeout=self._timeout + 1.0)
        except TimeoutError:
            future.cancel()
        self._loop.call_soon_threadsafe(self._loop.stop)
        self._thread.join(timeout=self._timeout + 1.0)
        self._loop.close()

    def __enter__(self) -> Self:
        return self

    def __exit__(self, *_: object) -> None:
        self.close()


def _load_nats_client() -> object:
    try:
        from nats.aio.client import Client
    except ImportError as error:
        raise OutboxPublishRejected(
            "nats-py is required for the JetStream publisher"
        ) from error
    return Client()


class DurableOutboxStore(Protocol):
    """PostgreSQL-backed acknowledgement seam.

    Implementations must update the claimed row in the same authority that
    selected it (normally ``outbox_events`` with tenant/lease fencing).  The
    adapter never stores pending events itself.
    """

    def acknowledge(
        self, event_id: UUID, lease_id: UUID, ack: DurablePublishAck
    ) -> None:
        """Record broker acknowledgement or raise on stale/cross-tenant claim."""


class PostgresOutboxNatsAdapter:
    """Publish a PostgreSQL outbox event through NATS with fail-closed checks."""

    def __init__(
        self, *, store: DurableOutboxStore, publisher: JetStreamPublisher
    ) -> None:
        self._store = store
        self._publisher = publisher

    def dispatch(self, event: OutboxEvent, lease: OutboxLease) -> DurablePublishAck:
        """Publish one claimed event and record its durable broker ack.

        The method is intentionally synchronous: a caller must not release a
        PostgreSQL claim before JetStream has confirmed persistence.  If the
        process dies after broker persistence but before the SQL acknowledgement,
        the next worker republishes with the same event/dedupe headers and
        JetStream reports a duplicate.  That replay is then acknowledged once
        by the store and cannot create a second business fact.
        """

        self._validate(event, lease)
        headers = {
            "x-metaplatform-tenant-id": str(event.tenant_id),
            "x-metaplatform-event-id": str(event.event_id),
            "x-metaplatform-dedupe-key": event.dedupe_key,
            "Nats-Msg-Id": event.dedupe_key,
            "x-metaplatform-lease-id": str(lease.lease_id),
            "x-metaplatform-lease-epoch": str(lease.epoch),
        }
        try:
            raw_ack = self._publisher.publish_with_ack(
                event.event_type,
                _encode_payload(event.payload),
                headers=headers,
            )
        except Exception as error:
            raise OutboxPublishRejected("NATS durable publish failed") from error

        if not isinstance(raw_ack, DurablePublishAck) or not _valid_ack(raw_ack):
            raise OutboxPublishRejected(
                "NATS publisher did not return a durable JetStream acknowledgement"
            )

        try:
            self._store.acknowledge(event.event_id, lease.lease_id, raw_ack)
        except Exception as error:
            raise OutboxPublishRejected(
                "durable publish succeeded but outbox acknowledgement was not recorded"
            ) from error
        return raw_ack

    @staticmethod
    def _validate(event: OutboxEvent, lease: OutboxLease) -> None:
        if event.tenant_id != lease.tenant_id:
            raise OutboxPublishRejected("event and lease tenant mismatch")
        if lease.epoch <= 0:
            raise OutboxPublishRejected("outbox lease epoch must be positive")
        if not event.event_type.strip():
            raise OutboxPublishRejected("event type is required")
        if not event.dedupe_key.strip():
            raise OutboxPublishRejected("dedupe key is required")
        if not event.payload:
            raise OutboxPublishRejected("outbox payload must not be empty")


def _encode_payload(payload: Mapping[str, object]) -> bytes:
    # Import locally so this boundary has no serialization side effects at
    # import time.  ``sort_keys`` gives NATS consumers deterministic replay
    # bytes while preserving the DB-owned payload semantics.
    import json

    try:
        return json.dumps(
            payload, ensure_ascii=False, separators=(",", ":"), sort_keys=True
        ).encode("utf-8")
    except (TypeError, ValueError) as error:
        raise OutboxPublishRejected("outbox payload is not canonical JSON") from error


def _valid_ack(ack: DurablePublishAck) -> bool:
    return bool(ack.stream.strip()) and ack.sequence > 0


__all__ = [
    "DurableDeliveryCursor",
    "DurableOutboxStore",
    "DurablePublishAck",
    "JetStreamPublisher",
    "NatsDelivery",
    "NatsEventDeliveryGuard",
    "NatsPyJetStreamPublisher",
    "OutOfOrderDelivery",
    "OutboxEvent",
    "OutboxLease",
    "OutboxPublishRejected",
    "PostgresOutboxNatsAdapter",
]
