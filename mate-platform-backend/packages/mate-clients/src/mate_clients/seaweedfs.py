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
from contextlib import AbstractAsyncContextManager, AsyncExitStack, asynccontextmanager
from dataclasses import dataclass
from typing import Literal, Protocol
from urllib.parse import quote
from uuid import UUID

import httpx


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


class S3RequestSigner(Protocol):
    """Deployment-owned signer; credentials never belong to this client."""

    def __call__(self, request: httpx.Request) -> httpx.Request: ...


class S3ObjectTransport:
    """Version-pinned S3 transport for a SeaweedFS S3 endpoint.

    The adapter deliberately does not implement or retain credentials. A
    deployment supplies an independently configured request signer (normally
    AWS SigV4) and must prove SeaweedFS versioning plus conditional
    If-None-Match/If-Match semantics in its target Gate. Every read, HEAD and
    delete addresses an explicit ``versionId``; a missing or ``null`` version
    is rejected rather than silently falling back to the latest object.
    """

    def __init__(
        self,
        *,
        endpoint: str,
        bucket: str,
        client: httpx.AsyncClient | None = None,
        request_signer: S3RequestSigner | None = None,
    ) -> None:
        parsed = httpx.URL(endpoint)
        if (
            parsed.scheme not in {"http", "https"}
            or parsed.query
            or parsed.fragment
            or not parsed.host
        ):
            raise ValueError("endpoint must be an absolute HTTP URL without query")
        if not re.fullmatch(r"[a-z0-9][a-z0-9.-]{1,62}", bucket):
            raise ValueError("invalid bucket")
        self._endpoint = parsed
        self._bucket = bucket
        self._client = client or httpx.AsyncClient()
        self._owns_client = client is None
        self._signer = request_signer

    def _url(self, key: ObjectKey, generation: str | None = None) -> httpx.URL:
        prefix = self._endpoint.path.rstrip("/")
        path = f"{prefix}/{quote(self._bucket, safe='')}/{quote(key.path, safe='/')}"
        url = self._endpoint.copy_with(path=path)
        if generation is not None:
            url = url.copy_with(query=f"versionId={quote(generation, safe='')}".encode())
        return url

    def _request(
        self,
        method: str,
        url: httpx.URL,
        *,
        headers: dict[str, str] | None = None,
        content: bytes | None = None,
    ) -> httpx.Request:
        try:
            request = httpx.Request(method, url, headers=headers, content=content)
            if self._signer is not None:
                request = self._signer(request)
            if not isinstance(request, httpx.Request):
                raise TypeError("request signer returned an invalid request")
            return request
        except Exception:  # noqa: BLE001 -- never expose signer details
            raise ObjectNotAvailable() from None

    async def _send(self, request: httpx.Request, *, stream: bool) -> httpx.Response:
        try:
            return await self._client.send(request, stream=stream)
        except Exception:  # noqa: BLE001 -- sanitize transport failures
            raise ObjectNotAvailable() from None

    @staticmethod
    def _status(response: httpx.Response, *, conflict: bool = False) -> None:
        if 200 <= response.status_code < 300:
            return
        if conflict and response.status_code in {409, 412}:
            raise ObjectConflict()
        raise ObjectNotAvailable()

    @staticmethod
    def _response_generation(response: httpx.Response) -> tuple[str, str]:
        generation = response.headers.get("x-amz-version-id")
        etag = response.headers.get("etag")
        if not generation or generation == "null" or not etag:
            raise ObjectNotAvailable()
        return generation, etag

    @classmethod
    def _observed_version(
        cls, expected: ObjectVersion, response: httpx.Response
    ) -> ObjectVersion:
        generation, etag = cls._response_generation(response)
        length_header = response.headers.get("content-length")
        media_type = response.headers.get("content-type")
        if length_header is None or media_type is None:
            raise ObjectNotAvailable()
        try:
            length = int(length_header)
            observed = ObjectVersion(
                expected.key,
                generation,
                etag,
                length,
                media_type,
                expected.sha256,
            )
        except (TypeError, ValueError):
            raise ObjectNotAvailable() from None
        if (
            observed.generation != expected.generation
            or observed.etag != expected.etag
            or observed.length != expected.length
            or observed.media_type != expected.media_type
        ):
            raise ObjectPinMismatch()
        return observed

    async def _head(self, version: ObjectVersion) -> ObjectVersion:
        response = await self._send(
            self._request(
                "HEAD",
                self._url(version.key, version.generation),
                headers={"If-Match": version.etag},
            ),
            stream=False,
        )
        try:
            self._status(response)
            return self._observed_version(version, response)
        finally:
            await response.aclose()

    async def create(
        self, key: ObjectKey, body: bytes, media_type: str
    ) -> ObjectVersion:
        if not isinstance(body, bytes) or not isinstance(media_type, str) or not media_type:
            raise ValueError("invalid object body")
        digest = hashlib.sha256(body).hexdigest()
        response = await self._send(
            self._request(
                "PUT",
                self._url(key),
                headers={
                    "Content-Type": media_type,
                    "Content-Length": str(len(body)),
                    "If-None-Match": "*",
                },
                content=body,
            ),
            stream=False,
        )
        try:
            self._status(response, conflict=True)
            generation, etag = self._response_generation(response)
        finally:
            await response.aclose()
        # PUT responses do not reliably carry object length/content type. A
        # versioned HEAD is required before the caller can bind the object.
        seed = ObjectVersion(key, generation, etag, len(body), media_type, digest)
        return await self._head(seed)

    @classmethod
    def _not_found(cls, response: httpx.Response) -> bool:
        return response.status_code in {404, 410}

    @staticmethod
    def _versioned_headers(version: ObjectVersion) -> dict[str, str]:
        return {"If-Match": version.etag}

    def read(
        self, version: ObjectVersion
    ) -> AbstractAsyncContextManager[tuple[ObjectVersion, AsyncIterable[bytes]]]:
        @asynccontextmanager
        async def _read() -> AsyncIterator[tuple[ObjectVersion, AsyncIterable[bytes]]]:
            response = await self._send(
                self._request(
                    "GET",
                    self._url(version.key, version.generation),
                    headers=self._versioned_headers(version),
                ),
                stream=True,
            )
            try:
                self._status(response)
                observed = self._observed_version(version, response)
                yield observed, response.aiter_bytes()
            finally:
                await response.aclose()

        return _read()

    async def delete(self, version: ObjectVersion) -> None:
        response = await self._send(
            self._request(
                "DELETE",
                self._url(version.key, version.generation),
                headers=self._versioned_headers(version),
            ),
            stream=False,
        )
        try:
            self._status(response, conflict=True)
        finally:
            await response.aclose()

    async def exists(self, version: ObjectVersion) -> bool:
        response = await self._send(
            self._request(
                "HEAD",
                self._url(version.key, version.generation),
                headers=self._versioned_headers(version),
            ),
            stream=False,
        )
        try:
            if self._not_found(response):
                return False
            self._status(response)
            self._observed_version(version, response)
            return True
        finally:
            await response.aclose()

    async def aclose(self) -> None:
        """Close only a client owned by this adapter."""

        if self._owns_client:
            await self._client.aclose()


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
