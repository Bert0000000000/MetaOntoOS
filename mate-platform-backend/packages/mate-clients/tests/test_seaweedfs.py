"""Client boundary tests; the transport double is not SeaweedFS acceptance."""

import asyncio
import importlib
import sys
from contextlib import asynccontextmanager
from dataclasses import replace
from pathlib import Path
from uuid import UUID

import pytest

sys.path.insert(0, str(Path(__file__).parents[1] / "src"))
DIGEST = "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"
TENANT = UUID("00000000-0000-0000-0000-000000000001")


@pytest.fixture
def api():
    return importlib.import_module("mate_clients.seaweedfs")


async def chunks(*parts):
    for part in parts:
        yield part


class Transport:
    """Only the external wire boundary is replaced; client validation is real."""

    def __init__(self, api, key):
        self.api, self.key = api, key
        self.version = api.ObjectVersion(key, "v1", '"etag1"', 3, "text/plain", DIGEST)
        self.body = (b"a", b"bc")
        self.calls = []
        self.error = None
        self.read_error = None
        self.exists_error = None
        self.present = True
        self.delete_removes = True

    async def create(self, key, body, media_type):
        self.calls.append(("create", key, body, media_type))
        if self.error:
            raise self.error
        return self.version

    @asynccontextmanager
    async def read(self, version):
        self.calls.append(("read", version))
        if self.error:
            raise self.error
        if self.read_error:
            raise self.read_error
        yield self.version, chunks(*self.body)

    async def delete(self, version):
        self.calls.append(("delete", version))
        if self.error:
            raise self.error
        if self.delete_removes:
            self.present = False

    async def exists(self, version):
        self.calls.append(("exists", version))
        if self.exists_error:
            raise self.exists_error
        return self.present


class Owner:
    def __init__(self, api):
        self.api = api
        self.calls = 0
        self.deny_at = None
        self.locked = False
        self.targets = []

    @asynccontextmanager
    async def fence(self, operation, target):
        self.targets.append((operation, target))
        self.locked = True
        try:
            yield self
        finally:
            self.locked = False

    async def recheck(self):
        assert self.locked
        self.calls += 1
        if self.calls == self.deny_at:
            raise self.api.ObjectNotAvailable()


@pytest.fixture
def setup(api):
    key = api.ObjectKey(TENANT, "restricted", "a" * 32)
    transport, owner = Transport(api, key), Owner(api)
    return (
        api.ObjectStore(transport, owner, max_bytes=8, timeout_seconds=1),
        transport,
        owner,
    )


def test_stage_hashes_stream_and_reads_back_exact_version(api, setup):
    assert api is not None, "SeaweedFS client owner is absent"
    client, transport, _ = setup
    result = asyncio.run(client.stage(transport.key, chunks(b"a", b"bc"), "text/plain"))
    assert result.sha256 == DIGEST
    assert transport.calls == [
        ("create", transport.key, b"abc", "text/plain"),
        ("read", result),
    ]


@pytest.mark.parametrize(
    "classification,locator",
    [
        ("../x", "a" * 32),
        ("a/b", "a" * 32),
        ("public", "../x"),
        ("public", "https://x"),
        ("", "a" * 32),
    ],
)
def test_unsafe_keys_reject_before_transport(api, classification, locator):
    with pytest.raises(ValueError):
        api.ObjectKey(TENANT, classification, locator)


def test_key_is_tenant_and_classification_scoped(api):
    assert (
        api.ObjectKey(TENANT, "restricted", "a" * 32).path
        == "tenant/00000000-0000-0000-0000-000000000001/restricted/" + "a" * 32
    )


@pytest.mark.parametrize(
    "field,value",
    [
        ("generation", "v2"),
        ("etag", '"other"'),
        ("length", 4),
        ("media_type", "application/json"),
        ("sha256", "0" * 64),
    ],
)
def test_read_rejects_each_changed_pin(api, setup, field, value):
    client, transport, _ = setup
    bound = transport.version
    transport.version = replace(bound, **{field: value})
    with pytest.raises(api.ObjectPinMismatch):
        asyncio.run(client.read(bound))


def test_read_rejects_other_tenant_response(api, setup):
    client, transport, _ = setup
    bound = transport.version
    transport.version = replace(bound, key=replace(bound.key, tenant_id=UUID(int=2)))
    with pytest.raises(api.ObjectPinMismatch):
        asyncio.run(client.read(bound))


@pytest.mark.parametrize("body", [(b"abd",), (b"ab",), (b"abcd",), (b"123456789",)])
def test_partial_or_corrupt_read_exposes_no_bytes(api, setup, body):
    client, transport, _ = setup
    transport.body = body
    with pytest.raises(api.ObjectPinMismatch):
        asyncio.run(client.read(transport.version))


def test_oversize_upload_has_no_storage_side_effect(api, setup):
    client, transport, _ = setup
    with pytest.raises(api.ObjectTooLarge):
        asyncio.run(client.stage(transport.key, chunks(b"123456789"), "text/plain"))
    assert transport.calls == []


def test_stage_rejects_corrupt_readback(api, setup):
    client, transport, _ = setup
    transport.body = (b"bad",)
    with pytest.raises(api.ObjectMutationIndeterminate):
        asyncio.run(client.stage(transport.key, chunks(b"abc"), "text/plain"))


def test_expired_or_withdrawn_owner_denies_read_return(api, setup):
    client, transport, owner = setup
    owner.deny_at = 2
    with pytest.raises(api.ObjectNotAvailable):
        asyncio.run(client.read(transport.version))
    assert owner.calls == 2
    assert not owner.locked


def test_denied_owner_has_no_storage_effect(api, setup):
    client, transport, owner = setup
    owner.deny_at = 1
    with pytest.raises(api.ObjectNotAvailable):
        asyncio.run(client.delete(transport.version))
    assert transport.calls == []


@pytest.mark.parametrize("operation", ["stage", "read", "delete"])
def test_timeout_is_typed_and_never_reports_mutation_success(api, setup, operation):
    client, transport, _ = setup
    transport.error = TimeoutError("secret transport endpoint")
    call = (
        client.stage(transport.key, chunks(b"abc"), "text/plain")
        if operation == "stage"
        else getattr(client, operation)(transport.version)
    )
    error = (
        api.ObjectNotAvailable
        if operation == "read"
        else api.ObjectMutationIndeterminate
    )
    with pytest.raises(error) as caught:
        asyncio.run(call)
    assert "secret" not in str(caught.value)
    assert caught.value.__cause__ is None


def test_conditional_create_conflict_never_retries_or_reads_existing(api, setup):
    client, transport, _ = setup
    transport.error = api.ObjectConflict()
    with pytest.raises(api.ObjectConflict):
        asyncio.run(client.stage(transport.key, chunks(b"abc"), "text/plain"))
    assert len(transport.calls) == 1


def test_delete_requires_verified_absence_of_exact_version(api, setup):
    client, transport, _ = setup
    asyncio.run(client.delete(transport.version))
    assert transport.calls == [
        ("delete", transport.version),
        ("exists", transport.version),
    ]


def test_delete_response_without_absence_remains_indeterminate(api, setup):
    client, transport, _ = setup
    transport.delete_removes = False
    with pytest.raises(api.ObjectMutationIndeterminate):
        asyncio.run(client.delete(transport.version))


def test_range_verifies_entire_object_before_slicing(api, setup):
    client, transport, _ = setup
    assert asyncio.run(client.read(transport.version, byte_range=(1, 3))) == b"bc"
    transport.body = (b"xbc",)
    with pytest.raises(api.ObjectPinMismatch):
        asyncio.run(client.read(transport.version, byte_range=(1, 3)))


def test_stream_rechecks_owner_before_each_chunk(api, setup):
    client, transport, owner = setup

    async def consume():
        stream = client.stream(transport.version, chunk_size=1)
        assert await anext(stream) == b"a"
        assert owner.locked, "the lifecycle fence must cover protected emission"
        owner.deny_at = owner.calls + 1
        with pytest.raises(api.ObjectNotAvailable):
            await anext(stream)

    asyncio.run(consume())


def test_stage_fence_binds_content_pins_not_just_locator(api, setup):
    client, transport, owner = setup
    asyncio.run(client.stage(transport.key, chunks(b"abc"), "text/plain"))
    assert owner.targets[0] == (
        "STAGE",
        api.StageTarget(transport.key, 3, "text/plain", DIGEST),
    )


@pytest.mark.parametrize("operation", ["stage", "delete"])
def test_conflict_after_write_ack_requires_reconciliation(api, setup, operation):
    client, transport, _ = setup
    if operation == "stage":
        transport.read_error = api.ObjectConflict()
        call = client.stage(transport.key, chunks(b"abc"), "text/plain")
    else:
        transport.exists_error = api.ObjectConflict()
        call = client.delete(transport.version)
    with pytest.raises(api.ObjectMutationIndeterminate):
        asyncio.run(call)


def test_client_enforces_timeout_on_hanging_transport(api, setup):
    _, transport, owner = setup

    @asynccontextmanager
    async def hanging_read(version):
        await asyncio.Event().wait()
        yield

    transport.read = hanging_read
    client = api.ObjectStore(transport, owner, timeout_seconds=0.01)
    with pytest.raises(api.ObjectNotAvailable):
        asyncio.run(client.read(transport.version))
    assert not owner.locked


@pytest.mark.parametrize(
    "field,value",
    [
        ("generation", "null"),
        ("generation", ""),
        ("etag", "\r\n"),
        ("length", True),
        ("length", -1),
        ("sha256", "A" * 64),
    ],
)
def test_invalid_pins_reject_before_storage(api, setup, field, value):
    _, transport, _ = setup
    with pytest.raises(ValueError):
        replace(transport.version, **{field: value})


def test_cancelled_mutation_propagates_and_releases_owner_fence(api, setup):
    client, transport, owner = setup
    transport.error = asyncio.CancelledError()
    with pytest.raises(asyncio.CancelledError):
        asyncio.run(client.delete(transport.version))
    assert not owner.locked


def test_stream_close_releases_owner_fence(api, setup):
    client, transport, owner = setup

    async def consume():
        stream = client.stream(transport.version, chunk_size=1)
        assert await anext(stream) == b"a"
        await stream.aclose()
        assert not owner.locked

    asyncio.run(consume())


def test_transport_context_is_closed_after_corrupt_read(api, setup):
    client, transport, _ = setup
    closed = []

    @asynccontextmanager
    async def corrupt_read(version):
        try:
            yield version, chunks(b"bad")
        finally:
            closed.append(True)

    transport.read = corrupt_read
    with pytest.raises(api.ObjectPinMismatch):
        asyncio.run(client.read(transport.version))
    assert closed == [True]


def test_owner_fence_timeout_applies_to_each_stream_acquisition(api, setup):
    _, transport, owner = setup
    original_fence = owner.fence

    @asynccontextmanager
    async def blocked_fence(operation, target):
        if owner.calls >= 2:
            await asyncio.sleep(0.05)
        async with original_fence(operation, target) as check:
            yield check

    owner.fence = blocked_fence
    client = api.ObjectStore(transport, owner, timeout_seconds=0.01)

    async def consume():
        stream = client.stream(transport.version)
        try:
            with pytest.raises(api.ObjectNotAvailable):
                await anext(stream)
        finally:
            await stream.aclose()

    asyncio.run(consume())
