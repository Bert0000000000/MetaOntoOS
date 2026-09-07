"""TDD tests for the SeaweedFS S3 transport boundary.

These tests exercise the HTTP contract only. They are not SeaweedFS acceptance;
the target deployment still needs a real versioned SeaweedFS conditional-semantics
probe before this adapter can be used by an Artifact owner.
"""

from __future__ import annotations

import asyncio
from hashlib import sha256
from uuid import UUID

import httpx
import pytest
from mate_clients.seaweedfs import (
    ObjectConflict,
    ObjectKey,
    ObjectNotAvailable,
    ObjectPinMismatch,
    ObjectVersion,
    S3ObjectTransport,
)

TENANT = UUID("00000000-0000-0000-0000-000000000001")
KEY = ObjectKey(TENANT, "restricted", "a" * 32)
BODY = b"abc"
DIGEST = sha256(BODY).hexdigest()
VERSION = ObjectVersion(KEY, "version-1", '"etag-1"', 3, "text/plain", DIGEST)


def _metadata() -> dict[str, str]:
    return {
        "x-amz-version-id": VERSION.generation,
        "etag": VERSION.etag,
        "content-length": str(VERSION.length),
        "content-type": VERSION.media_type,
    }


def _transport(handler, signed: list[httpx.Request] | None = None):
    def sign(request: httpx.Request) -> httpx.Request:
        if signed is not None:
            signed.append(request)
        request.headers["x-test-signed"] = "true"
        return request

    client = httpx.AsyncClient(transport=httpx.MockTransport(handler))
    return S3ObjectTransport(
        endpoint="http://seaweedfs.local/s3",
        bucket="artifact-content",
        client=client,
        request_signer=sign,
    ), client


def test_create_uses_conditional_put_and_head_observes_exact_version() -> None:
    requests: list[httpx.Request] = []

    async def handler(request: httpx.Request) -> httpx.Response:
        assert request.headers["x-test-signed"] == "true"
        if request.method == "PUT":
            assert request.headers["if-none-match"] == "*"
            assert request.headers["content-type"] == "text/plain"
            assert request.read() == BODY
            return httpx.Response(200, headers=_metadata())
        assert request.method == "HEAD"
        assert request.url.params["versionId"] == VERSION.generation
        return httpx.Response(200, headers=_metadata())

    transport, client = _transport(handler, requests)
    try:
        result = asyncio.run(transport.create(KEY, BODY, "text/plain"))
    finally:
        asyncio.run(client.aclose())

    assert result == VERSION
    assert [request.method for request in requests] == ["PUT", "HEAD"]


def test_read_uses_exact_version_and_etag_and_closes_response() -> None:
    requests: list[httpx.Request] = []

    async def handler(request: httpx.Request) -> httpx.Response:
        assert request.method == "GET"
        assert request.url.params["versionId"] == VERSION.generation
        assert request.headers["if-match"] == VERSION.etag
        return httpx.Response(200, headers=_metadata(), content=BODY)

    transport, client = _transport(handler, requests)

    async def consume() -> tuple[ObjectVersion, bytes]:
        async with transport.read(VERSION) as (observed, body):
            return observed, b"".join([part async for part in body])

    try:
        observed, body = asyncio.run(consume())
    finally:
        asyncio.run(client.aclose())

    assert observed == VERSION
    assert body == BODY
    assert len(requests) == 1


def test_read_rejects_provider_pin_mismatch_before_exposing_body() -> None:
    async def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(
            200,
            headers={**_metadata(), "etag": '"different"'},
            content=BODY,
        )

    transport, client = _transport(handler)

    async def consume() -> None:
        async with transport.read(VERSION):
            raise AssertionError("mismatched response must not expose body")

    try:
        with pytest.raises(ObjectPinMismatch):
            asyncio.run(consume())
    finally:
        asyncio.run(client.aclose())


def test_create_conflict_is_typed_and_never_adopts_existing_object() -> None:
    requests: list[httpx.Request] = []

    async def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(412)

    transport, client = _transport(handler, requests)
    try:
        with pytest.raises(ObjectConflict):
            asyncio.run(transport.create(KEY, BODY, "text/plain"))
    finally:
        asyncio.run(client.aclose())

    assert [request.method for request in requests] == ["PUT"]


def test_delete_sends_exact_version_and_etag_and_conflict_is_typed() -> None:
    requests: list[httpx.Request] = []

    async def handler(request: httpx.Request) -> httpx.Response:
        assert request.method == "DELETE"
        assert request.url.params["versionId"] == VERSION.generation
        assert request.headers["if-match"] == VERSION.etag
        return httpx.Response(412)

    transport, client = _transport(handler, requests)
    try:
        with pytest.raises(ObjectConflict):
            asyncio.run(transport.delete(VERSION))
    finally:
        asyncio.run(client.aclose())

    assert len(requests) == 1


def test_exists_checks_the_exact_version_and_maps_not_found_to_false() -> None:
    present = True

    async def handler(request: httpx.Request) -> httpx.Response:
        assert request.method == "HEAD"
        assert request.url.params["versionId"] == VERSION.generation
        assert request.headers["if-match"] == VERSION.etag
        if not present:
            return httpx.Response(404)
        return httpx.Response(200, headers=_metadata())

    transport, client = _transport(handler)

    async def check() -> tuple[bool, bool]:
        nonlocal present
        first = await transport.exists(VERSION)
        present = False
        second = await transport.exists(VERSION)
        return first, second

    try:
        assert asyncio.run(check()) == (True, False)
    finally:
        asyncio.run(client.aclose())


def test_create_rejects_unversioned_provider_response() -> None:
    async def handler(request: httpx.Request) -> httpx.Response:
        if request.method == "PUT":
            return httpx.Response(200)
        return httpx.Response(
            200,
            headers={
                **_metadata(),
                "x-amz-version-id": "null",
            },
        )

    transport, client = _transport(handler)
    try:
        with pytest.raises(ObjectNotAvailable):
            asyncio.run(transport.create(KEY, BODY, "text/plain"))
    finally:
        asyncio.run(client.aclose())
