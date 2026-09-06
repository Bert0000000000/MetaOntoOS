"""Bounded ObjectStore boundary for the selected SeaweedFS provider.

This module contains no credentials, HTTP implementation, Artifact metadata store,
or authorization authority. A deployment must supply a Gate-validated transport
and an Artifact-owner fence that authenticates both subjects and rechecks current
Run/Lease, approval, retention, withdrawal and maintenance-job authority. Calling
these internal Python ports is not a public authenticated service entry point.
"""

from __future__ import annotations

import asyncio
import hashlib
import math
import re
from collections.abc import AsyncIterable, AsyncIterator
from contextlib import AbstractAsyncContextManager, AsyncExitStack
from dataclasses import dataclass
from typing import Literal, Protocol
from uuid import UUID


class ObjectStoreError(Exception):
    """Sanitized boundary failure; never attach transport response or credentials."""


class ObjectNotAvailable(ObjectStoreError):
    pass


class ObjectPinMismatch(ObjectStoreError):
    pass


class ObjectConflict(ObjectStoreError):
    """A conditional operation definitely did not execute."""


class ObjectTooLarge(ObjectStoreError):
    pass


class ObjectMutationIndeterminate(ObjectStoreError):
    """Owner must reconcile the exact target; no blind retry or successful receipt."""


@dataclass(frozen=True)
class ObjectKey:
    tenant_id: UUID
    classification: str
    locator: str

    def __post_init__(self) -> None:
        if not isinstance(self.tenant_id, UUID) or self.tenant_id.int == 0:
            raise ValueError("invalid tenant")
        if not re.fullmatch(r"[a-z][a-z0-9_-]{0,63}", self.classification):
            raise ValueError("invalid classification")
        if not re.fullmatch(r"[a-f0-9]{32,64}", self.locator):
            raise ValueError("invalid owner locator")

    @property
    def path(self) -> str:
        return f"tenant/{self.tenant_id}/{self.classification}/{self.locator}"


@dataclass(frozen=True)
class ObjectVersion:
    key: ObjectKey
    generation: str
    etag: str
    length: int
    media_type: str
    sha256: str

    def __post_init__(self) -> None:
        if not isinstance(self.key, ObjectKey):
            raise TypeError("invalid object key")
        for token in (self.generation, self.etag, self.media_type):
            if (
                not isinstance(token, str)
                or not token
                or len(token) > 1024
                or any(ord(c) < 32 or ord(c) == 127 for c in token)
            ):
                raise ValueError("invalid object pin")
        if self.generation == "null":
            raise ValueError("unversioned object is unsupported")
        if type(self.length) is not int or not 0 <= self.length <= 2**53 - 1:
            raise ValueError("invalid length")
        if not re.fullmatch(r"[a-f0-9]{64}", self.sha256):
            raise ValueError("invalid SHA256")


@dataclass(frozen=True)
class StageTarget:
    key: ObjectKey
    length: int
    media_type: str
    sha256: str

    def __post_init__(self) -> None:
        ObjectVersion(
            self.key,
            "validation",
            "validation",
            self.length,
            self.media_type,
            self.sha256,
        )


class ObjectTransport(Protocol):
    """Provider adapter contract requiring real conditional semantics.

    create MUST atomically use create-if-absent; it never overwrites. read MUST
    address the exact generation AND ETag, never latest. delete MUST condition
    on both pins and delete only that generation. exists must check that exact
    generation: a delete marker/latest-key 404 does not prove version absence.
    Unsupported semantics fail closed; no HEAD-then-write/delete emulation.
    Returned read metadata must be observed from the provider, not copied from
    the request. The context manager closes response streams on every exit.
    The provider owns bounded chunk sizes, credentials and operation deadlines.
    """

    async def create(
        self, key: ObjectKey, body: bytes, media_type: str
    ) -> ObjectVersion: ...

    def read(
        self, version: ObjectVersion
    ) -> AbstractAsyncContextManager[tuple[ObjectVersion, AsyncIterable[bytes]]]: ...

    async def delete(self, version: ObjectVersion) -> None: ...

    async def exists(self, version: ObjectVersion) -> bool: ...


class OwnerCheck(Protocol):
    async def recheck(self) -> None:
        """Reject unless current owner authorization still holds at wall clock now."""
        ...


Operation = Literal["STAGE", "READ", "DELETE"]


class ObjectOwner(Protocol):
    def fence(
        self, operation: Operation, target: StageTarget | ObjectVersion
    ) -> AbstractAsyncContextManager[OwnerCheck]:
        """Keep owner locks/job fencing until exit; exceptions must propagate.

        STAGE binds the immutable command, locator, content pins and idempotency
        before transfer. DELETE requires a claimed exact job, current job lease
        and no legal hold, and excludes concurrent seal/hold/repair. The caller
        must reconcile cancelled/indeterminate operations durably. This client
        never marks jobs, lifecycle state, Evidence or Receipts successful.
        """
        ...


class ObjectStore:
    def __init__(
        self,
        transport: ObjectTransport,
        owner: ObjectOwner,
        *,
        max_bytes: int = 8 * 1024 * 1024,
        timeout_seconds: float = 30,
    ) -> None:
        if type(max_bytes) is not int or not 0 < max_bytes <= 64 * 1024 * 1024:
            raise ValueError("invalid byte limit")
        if not math.isfinite(timeout_seconds) or timeout_seconds <= 0:
            raise ValueError("invalid timeout")
        self._transport, self._owner = transport, owner
        self._max_bytes, self._timeout = max_bytes, timeout_seconds

    async def _collect(self, body: AsyncIterable[bytes], limit: int) -> bytes:
        result = bytearray()
        async for part in body:
            if not isinstance(part, bytes):
                raise ObjectPinMismatch()
            if len(result) + len(part) > limit:
                raise ObjectTooLarge()
            result.extend(part)
        return bytes(result)

    async def _verified(self, version: ObjectVersion) -> bytes:
        if version.length > self._max_bytes:
            raise ObjectTooLarge()
        try:
            async with self._transport.read(version) as (observed, body):
                if observed != version:
                    raise ObjectPinMismatch()
                data = await self._collect(body, version.length)
            if (
                len(data) != version.length
                or hashlib.sha256(data).hexdigest() != version.sha256
            ):
                raise ObjectPinMismatch()
            return data
        except ObjectTooLarge:
            raise ObjectPinMismatch() from None

    async def stage(
        self, key: ObjectKey, body: AsyncIterable[bytes], media_type: str
    ) -> ObjectVersion:
        """Stage bytes only; owner seals metadata separately after verified upload.

        Bounded upload buffering prevents invalid/oversized input causing a write.
        Any failure after dispatch leaves an inaccessible staged object to owner
        reconciliation. An existing object is never adopted on create conflict.
        """
        dispatched = False
        acknowledged = False
        try:
            async with asyncio.timeout(self._timeout):
                data = await self._collect(body, self._max_bytes)
                digest = hashlib.sha256(data).hexdigest()
                target = StageTarget(key, len(data), media_type, digest)
                async with self._owner.fence("STAGE", target) as check:
                    await check.recheck()
                    dispatched = True
                    observed = await self._transport.create(key, data, media_type)
                    acknowledged = True
                    if (
                        observed.key != key
                        or observed.length != len(data)
                        or observed.media_type != media_type
                        or observed.sha256 != digest
                    ):
                        raise ObjectPinMismatch()
                    await self._verified(observed)
                    await check.recheck()
                    return observed
        except ObjectConflict:
            if acknowledged:
                raise ObjectMutationIndeterminate() from None
            raise ObjectConflict() from None
        except asyncio.CancelledError:
            # Preserve cancellation; the owner records dispatched jobs as uncertain.
            raise
        except Exception as exc:  # noqa: BLE001 -- sanitize untrusted provider failures
            if dispatched:
                raise ObjectMutationIndeterminate() from None
            if isinstance(exc, ObjectStoreError):
                raise type(exc)() from None
            raise ObjectNotAvailable() from None

    async def read(
        self, version: ObjectVersion, *, byte_range: tuple[int, int] | None = None
    ) -> bytes:
        """Half-open range after complete integrity validation; no unverified prefix."""
        if byte_range is not None:
            start, end = byte_range
            if (
                type(start) is not int
                or type(end) is not int
                or not 0 <= start < end <= version.length
            ):
                raise ValueError("invalid byte range")
        try:
            async with asyncio.timeout(self._timeout):
                async with self._owner.fence("READ", version) as check:
                    await check.recheck()
                    data = await self._verified(version)
                    await check.recheck()
                    return (
                        data
                        if byte_range is None
                        else data[byte_range[0] : byte_range[1]]
                    )
        except (ObjectPinMismatch, ObjectTooLarge) as exc:
            raise type(exc)() from None
        except Exception:  # noqa: BLE001 -- unavailable without provider details
            raise ObjectNotAvailable() from None

    async def stream(
        self, version: ObjectVersion, *, chunk_size: int = 64 * 1024
    ) -> AsyncIterator[bytes]:
        """Verify all bytes first; fence each emission. Consumers must aclose().

        A suspended consumer holds the current fence until advance/close. Never
        enclose yield in asyncio.timeout: that would cancel the consumer's task.
        """
        if type(chunk_size) is not int or chunk_size <= 0:
            raise ValueError("invalid chunk size")
        data = await self.read(version)
        for offset in range(0, len(data), chunk_size):
            try:
                async with AsyncExitStack() as stack:
                    async with asyncio.timeout(self._timeout):
                        check = await stack.enter_async_context(
                            self._owner.fence("READ", version)
                        )
                        await check.recheck()
                        part = data[offset : offset + chunk_size]
                    yield part
            except Exception:  # noqa: BLE001 -- unavailable without provider details
                raise ObjectNotAvailable() from None

    async def delete(self, version: ObjectVersion) -> None:
        """Return only after exact-generation absence; this is not a Receipt."""
        dispatched = False
        acknowledged = False
        try:
            async with asyncio.timeout(self._timeout):
                async with self._owner.fence("DELETE", version) as check:
                    await check.recheck()
                    dispatched = True
                    await self._transport.delete(version)
                    acknowledged = True
                    if await self._transport.exists(version) is not False:
                        raise ObjectMutationIndeterminate()
                    await check.recheck()
        except ObjectConflict:
            if acknowledged:
                raise ObjectMutationIndeterminate() from None
            raise ObjectConflict() from None
        except asyncio.CancelledError:
            raise
        except Exception:  # noqa: BLE001 -- preserve mutation uncertainty, redact transport
            if dispatched:
                raise ObjectMutationIndeterminate() from None
            raise ObjectNotAvailable() from None
