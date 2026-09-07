"""Exercise the real JetStream publisher and Inbox worker in separate processes.

This runner is intentionally disposable: it only touches a stream whose name
is supplied by ``SPRINT12_NATS_E2E_STREAM`` (default ``SPRINT12_E2E_EVENTS``).
It does not create or stop a NATS server.  Start an isolated JetStream server,
then run this script with the repository virtualenv.
"""

from __future__ import annotations

import asyncio
import json
import multiprocessing as mp
import os
import time
from queue import Empty
from typing import Any
from uuid import UUID, uuid4

from mate_platform.messaging.inbox import (
    InboxClaim,
    InboxEvent,
    InboxStatus,
    NatsInboxWorker,
)
from mate_platform.messaging.nats import (
    NatsPyJetStreamPublisher,
    OutboxEvent,
    OutboxLease,
    PostgresOutboxNatsAdapter,
)
from nats.aio.client import Client
from nats.js.errors import NotFoundError

NATS_URL = os.environ.get("SPRINT12_NATS_E2E_URL", "nats://127.0.0.1:4223")
STREAM = os.environ.get("SPRINT12_NATS_E2E_STREAM", "SPRINT12_E2E_EVENTS")
SUBJECT = "sprint12.e2e.authority.changed.v1"
TENANT = UUID("10000000-0000-0000-0000-000000000001")
EVENT = UUID("10000000-0000-0000-0000-000000000101")
LEASE = UUID("10000000-0000-0000-0000-000000000102")


class WorkerStore:
    """Small process-local test double for the already-tested SQL seam."""

    def __init__(self) -> None:
        self.claim = InboxClaim(
            claim_id=uuid4(),
            event_id=EVENT,
            tenant_id=TENANT,
            consumer="sprint12-e2e-worker",
            worker_id=uuid4(),
            status=InboxStatus.CLAIMED,
        )
        self.succeeded = False

    def record(self, event: InboxEvent) -> bool:
        return True

    def claim_event(self, **_: object) -> InboxClaim:
        return self.claim

    def acknowledge(self, claim: InboxClaim) -> None:
        self.succeeded = True

    def retry(self, claim: InboxClaim, **_: object) -> None:
        raise RuntimeError("unexpected worker retry")

    def is_succeeded(self, **_: object) -> bool:
        return self.succeeded


class WorkerCursor:
    def __init__(self) -> None:
        self.sequences: list[int] = []

    def record(self, delivery: Any) -> bool:
        self.sequences.append(delivery.sequence)
        return True


async def _consume_one(result_queue: Any) -> None:
    client = Client()
    await client.connect(NATS_URL, name="sprint12-e2e-worker")
    js = client.jetstream()
    subscription = await js.pull_subscribe(
        "sprint12.e2e.>", durable="SPRINT12_E2E_WORKER", stream=STREAM
    )
    result_queue.put({"ready": True})
    message = (await subscription.fetch(1, timeout=10))[0]
    headers = {key.lower(): value for key, value in (message.headers or {}).items()}
    event = InboxEvent(
        event_id=UUID(headers["x-metaplatform-event-id"]),
        tenant_id=UUID(headers["x-metaplatform-tenant-id"]),
        event_type=message.subject,
        payload=json.loads(message.data.decode("utf-8")),
        dedupe_key=headers["x-metaplatform-dedupe-key"],
        stream=STREAM,
        sequence=message.metadata.sequence.stream,
    )
    store = WorkerStore()
    cursor = WorkerCursor()
    handled: list[UUID] = []
    worker = NatsInboxWorker(
        store=store,  # type: ignore[arg-type]
        cursor=cursor,  # type: ignore[arg-type]
        consumer="sprint12-e2e-worker",
        worker_id=store.claim.worker_id,  # type: ignore[arg-type]
        handler=lambda value: handled.append(value.event_id),
    )
    accepted = worker.consume_once(event)
    await message.ack()
    result_queue.put(
        {
            "accepted": accepted,
            "handled": [str(value) for value in handled],
            "cursor": cursor.sequences,
            "payload": dict(event.payload),
        }
    )
    await client.drain()


def _consume_process(result_queue: Any) -> None:
    asyncio.run(_consume_one(result_queue))


async def _prepare_stream() -> None:
    client = Client()
    await client.connect(NATS_URL, name="sprint12-e2e-setup")
    js = client.jetstream()
    try:
        await js.delete_stream(STREAM)
    except NotFoundError:
        await asyncio.sleep(0)
    await js.add_stream(
        name=STREAM, subjects=["sprint12.e2e.>"], duplicate_window=120
    )
    await client.drain()


class RecordingStore:
    def __init__(self) -> None:
        self.acks: list[object] = []

    def acknowledge(self, event_id: UUID, lease_id: UUID, ack: object) -> None:
        self.acks.append(ack)


def main() -> None:
    asyncio.run(_prepare_stream())
    context = mp.get_context("spawn")
    results = context.Queue()
    process = context.Process(target=_consume_process, args=(results,))
    process.start()
    try:
        deadline = time.monotonic() + 10
        while time.monotonic() < deadline:
            try:
                ready = results.get(timeout=0.25)
                break
            except Empty:
                continue
        else:
            raise RuntimeError("JetStream worker did not become ready")
        if ready != {"ready": True}:
            raise RuntimeError(f"unexpected worker readiness: {ready!r}")

        event = OutboxEvent(
            event_id=EVENT,
            tenant_id=TENANT,
            event_type=SUBJECT,
            payload={"resource": "employee_runs"},
            dedupe_key="sprint12:e2e:event-1",
        )
        lease = OutboxLease(lease_id=LEASE, tenant_id=TENANT, epoch=1)
        store = RecordingStore()
        with NatsPyJetStreamPublisher(
            servers=NATS_URL, stream=STREAM, name="sprint12-e2e-publisher"
        ) as publisher:
            adapter = PostgresOutboxNatsAdapter(store=store, publisher=publisher)
            first = adapter.dispatch(event, lease)
            worker_result = results.get(timeout=15)
            second = adapter.dispatch(event, lease)

        process.join(timeout=10)
        if process.exitcode != 0:
            raise RuntimeError(f"worker process failed: exit={process.exitcode}")
        expected_worker = {
            "accepted": True,
            "handled": [str(EVENT)],
            "cursor": [1],
            "payload": {"resource": "employee_runs"},
        }
        if worker_result != expected_worker:
            raise RuntimeError(
                f"worker result mismatch: expected={expected_worker!r} actual={worker_result!r}"
            )
        if first.duplicate or not second.duplicate or first.sequence != second.sequence:
            raise RuntimeError(
                f"JetStream dedupe mismatch: first={first!r} second={second!r}"
            )
        print(
            json.dumps(
                {
                    "status": "PASS",
                    "stream": STREAM,
                    "published_sequence": first.sequence,
                    "duplicate_sequence": second.sequence,
                    "worker": worker_result,
                },
                sort_keys=True,
            )
        )
    finally:
        if process.is_alive():
            process.terminate()
            process.join(timeout=5)


if __name__ == "__main__":
    main()
