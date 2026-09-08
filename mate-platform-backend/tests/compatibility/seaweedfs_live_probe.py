"""Explicit disposable provider probe; not collected by the default test glob.

Run scripts/test-seaweedfs-provider.ps1. No Artifact owner, Gate or Receipt is
created. Credentials exist only inside this process and its disposable config.
The selected 4.45 image includes the named-version conditional-read fix; this is
a compatibility candidate, not production image admission.
Upstream fix: https://github.com/seaweedfs/seaweedfs/commit/d8a189f07f9d6c11fef5f12131355d6cff740806
Registry pin observed with: docker buildx imagetools inspect chrislusf/seaweedfs:4.45
"""

from __future__ import annotations

import asyncio
import hashlib
import json
import secrets
import subprocess
import sys
import tempfile
import time
from collections.abc import Iterator
from dataclasses import dataclass, replace
from pathlib import Path
from urllib.parse import quote
from uuid import uuid4
from xml.etree import ElementTree

import httpx
import pytest
from botocore.auth import S3SigV4Auth
from botocore.awsrequest import AWSRequest
from botocore.credentials import Credentials

sys.path.insert(
    0, str(Path(__file__).resolve().parents[2] / "packages/mate-clients/src")
)
from mate_clients.seaweedfs import (
    ObjectConflict,
    ObjectKey,
    ObjectNotAvailable,
    ObjectVersion,
    S3ObjectTransport,
)

IMAGE = "chrislusf/seaweedfs@sha256:fc9f76fa993ad69966ffeb2f65d0318fcae39c6f8e20cf68ef7b3a5cb97769e5"
LABEL = "metaplatform.disposable-seaweedfs-probe"
BODY = b'{"probe":"real-seaweedfs","explicit_null":null}'


def docker(*args: str) -> str:
    result = subprocess.run(
        ["docker", *args], capture_output=True, text=True, timeout=120, check=False
    )
    if result.returncode:
        # Never include container output/configuration in exceptions.
        raise RuntimeError(f"Docker {args[0]} failed with exit {result.returncode}")
    return result.stdout.strip()


@dataclass(repr=False)
class Provider:
    endpoint: str
    credentials: Credentials

    def sign(self, request: httpx.Request) -> httpx.Request:
        signing = AWSRequest(
            method=request.method,
            url=str(request.url),
            data=request.content,
            headers=dict(request.headers),
        )
        S3SigV4Auth(self.credentials, "s3", "us-east-1").add_auth(signing)
        return httpx.Request(
            request.method,
            request.url,
            content=request.content,
            headers=dict(signing.headers.items()),
        )

    async def request(
        self,
        method: str,
        path: str,
        body: bytes = b"",
        headers: dict[str, str] | None = None,
        timeout: float = 20,
    ) -> httpx.Response:
        async with httpx.AsyncClient(timeout=timeout, trust_env=False) as client:
            return await client.send(
                self.sign(
                    httpx.Request(
                        method,
                        self.endpoint + path,
                        content=body,
                        headers=headers,
                    )
                )
            )

    async def bucket(self, *, versioned: bool = True) -> str:
        name = "probe-" + uuid4().hex
        response = await self.request("PUT", "/" + name)
        assert response.status_code == 200, "authenticated bucket creation refused"
        if versioned:
            response = await self.request(
                "PUT",
                "/" + name + "?versioning",
                (
                    b'<VersioningConfiguration xmlns="http://s3.amazonaws.com/doc/2006-03-01/">'
                    b"<Status>Enabled</Status></VersioningConfiguration>"
                ),
                {"Content-Type": "application/xml"},
            )
            assert response.status_code == 200, "provider refused bucket versioning"
        return name

    def transport(self, bucket: str, client: httpx.AsyncClient) -> S3ObjectTransport:
        return S3ObjectTransport(
            endpoint=self.endpoint,
            bucket=bucket,
            client=client,
            request_signer=self.sign,
        )


@pytest.fixture(scope="module")
def provider() -> Iterator[Provider]:
    token = uuid4().hex
    name = "mp-seaweed-probe-" + token
    # No persistent data volumes or host service networking. Only this exact labeled
    # container is removed; the temporary config is managed by TemporaryDirectory.
    docker("image", "inspect", IMAGE)
    with tempfile.TemporaryDirectory(prefix="mp-seaweed-probe-") as directory:
        access, secret = secrets.token_hex(16), secrets.token_hex(32)
        config = Path(directory) / "s3.json"
        config.write_text(
            json.dumps(
                {
                    "identities": [
                        {
                            "name": "disposable-provider-probe",
                            "credentials": [{"accessKey": access, "secretKey": secret}],
                            "actions": ["Admin", "Read", "Write", "List", "Tagging"],
                        }
                    ]
                }
            ),
            encoding="utf-8",
        )
        try:
            docker(
                "run",
                "-d",
                "--name",
                name,
                "--label",
                f"{LABEL}={token}",
                "--publish",
                "127.0.0.1::8333",
                "--tmpfs",
                "/data:rw,size=134217728",
                "--mount",
                f"type=bind,source={directory},target=/probe-config,readonly",
                IMAGE,
                "server",
                "-dir=/data",
                "-s3",
                "-s3.config=/probe-config/s3.json",
                "-ip=127.0.0.1",
                "-s3.ip.bind=0.0.0.0",
                "-volume.max=64",
                "-master.volumeSizeLimitMB=32",
            )
            binding = docker("port", name, "8333/tcp")
            assert binding.startswith("127.0.0.1:"), "probe must bind loopback only"
            instance = Provider("http://" + binding, Credentials(access, secret))
            for _ in range(60):
                try:
                    response = asyncio.run(instance.request("GET", "/", timeout=2))
                    if response.status_code == 200:
                        break
                except httpx.HTTPError:
                    pass
                time.sleep(1)
            else:
                pytest.fail("authenticated disposable S3 endpoint did not become ready")
            yield instance
        finally:
            # A timed-out docker run may still have created the container.
            # Resolve only this invocation's exact name and verify its token.
            if docker("ps", "-a", "--filter", f"name=^/{name}$", "--format", "{{.ID}}"):
                facts = json.loads(docker("inspect", name))[0]
                if facts["Config"]["Labels"].get(LABEL) != token:
                    raise RuntimeError("refusing cleanup: container label changed")
                docker("rm", "-f", "-v", facts["Id"])


def key() -> ObjectKey:
    return ObjectKey(uuid4(), "internal", uuid4().hex)


def require_status(response: httpx.Response, expected: int) -> None:
    """Report only provider error classification; no headers/signatures/body."""
    code = None
    if response.status_code != expected:
        try:
            code = ElementTree.fromstring(response.content).findtext("Code")
        except ElementTree.ParseError:
            pass
    assert response.status_code == expected, (
        f"provider HTTP {response.status_code}, code={code}"
    )


def test_real_versioned_put_get_observes_generation_and_content(
    provider: Provider,
) -> None:
    async def run() -> None:
        bucket = await provider.bucket()
        async with httpx.AsyncClient(timeout=20, trust_env=False) as client:
            transport = provider.transport(bucket, client)
            version = await transport.create(key(), BODY, "application/json")
            assert version.generation and version.generation != "null"
            assert version.etag and version.length == len(BODY)
            assert version.sha256 == hashlib.sha256(BODY).hexdigest()
            async with transport.read(version) as (observed, chunks):
                content = b"".join([chunk async for chunk in chunks])
            assert observed == version
            assert content == BODY

    asyncio.run(run())


def test_duplicate_conditional_create_does_not_overwrite(provider: Provider) -> None:
    async def run() -> None:
        bucket = await provider.bucket()
        async with httpx.AsyncClient(timeout=20, trust_env=False) as client:
            transport = provider.transport(bucket, client)
            target = key()
            version = await transport.create(target, BODY, "application/json")
            with pytest.raises(ObjectConflict):
                await transport.create(target, b"overwrite", "application/json")
            latest = await provider.request("GET", f"/{bucket}/{target.path}")
            require_status(latest, 200)
            assert latest.content == BODY
            async with transport.read(version) as (_, chunks):
                assert b"".join([chunk async for chunk in chunks]) == BODY

    asyncio.run(run())


def test_unsigned_request_is_rejected(provider: Provider) -> None:
    response = httpx.get(provider.endpoint + "/", trust_env=False, timeout=20)
    assert response.status_code == 403


def test_unversioned_upload_is_not_adopted(provider: Provider) -> None:
    async def run() -> None:
        bucket = await provider.bucket(versioned=False)
        async with httpx.AsyncClient(timeout=20, trust_env=False) as client:
            with pytest.raises(ObjectNotAvailable):
                await provider.transport(bucket, client).create(
                    key(), BODY, "application/json"
                )

    asyncio.run(run())


def test_exact_version_survives_latest_replacement(provider: Provider) -> None:
    async def run() -> None:
        bucket = await provider.bucket()
        async with httpx.AsyncClient(timeout=20, trust_env=False) as client:
            transport = provider.transport(bucket, client)
            target = key()
            version = await transport.create(target, BODY, "application/json")
            response = await provider.request(
                "PUT",
                f"/{bucket}/{target.path}",
                b"new-latest",
                {"Content-Type": "application/json"},
            )
            assert response.status_code == 200
            assert response.headers.get("x-amz-version-id") != version.generation
            unconditioned = await provider.request(
                "GET",
                f"/{bucket}/{target.path}?versionId="
                + quote(version.generation, safe=""),
            )
            require_status(unconditioned, 200)
            assert unconditioned.content == BODY
            print("old version without If-Match: HTTP 200, original bytes verified")
            pinned = await provider.request(
                "GET",
                f"/{bucket}/{target.path}?versionId="
                + quote(version.generation, safe=""),
                headers={"If-Match": version.etag},
            )
            require_status(pinned, 200)
            async with transport.read(version) as (_, chunks):
                assert b"".join([chunk async for chunk in chunks]) == BODY

    asyncio.run(run())


def test_wrong_etag_delete_is_refused_and_version_remains(provider: Provider) -> None:
    async def run() -> None:
        bucket = await provider.bucket()
        async with httpx.AsyncClient(timeout=20, trust_env=False) as client:
            transport = provider.transport(bucket, client)
            version = await transport.create(key(), BODY, "application/json")
            with pytest.raises(ObjectConflict):
                await transport.delete(replace(version, etag='"wrong-etag"'))
            assert await transport.exists(version)

    asyncio.run(run())


def test_exact_version_delete_leaves_no_generation(provider: Provider) -> None:
    async def run() -> None:
        bucket = await provider.bucket()
        async with httpx.AsyncClient(timeout=20, trust_env=False) as client:
            transport = provider.transport(bucket, client)
            version = await transport.create(key(), BODY, "application/json")
            newer = await provider.request(
                "PUT",
                f"/{bucket}/{version.key.path}",
                b"new-latest",
                {"Content-Type": "application/json"},
            )
            require_status(newer, 200)
            newer_generation = newer.headers["x-amz-version-id"]
            assert newer_generation not in {"null", version.generation}
            await transport.delete(version)
            exact = await provider.request(
                "HEAD",
                f"/{bucket}/{version.key.path}?versionId="
                + quote(version.generation, safe=""),
                headers={"If-Match": version.etag},
            )
            unconditioned = await provider.request(
                "GET",
                f"/{bucket}/{version.key.path}?versionId="
                + quote(version.generation, safe=""),
            )
            require_status(unconditioned, 404)
            print("deleted old version without If-Match: HTTP 404")
            newer_read = await provider.request(
                "GET",
                f"/{bucket}/{version.key.path}?versionId="
                + quote(newer_generation, safe=""),
            )
            require_status(newer_read, 200)
            assert newer_read.content == b"new-latest"
            latest = await provider.request("GET", f"/{bucket}/{version.key.path}")
            require_status(latest, 200)
            assert latest.content == b"new-latest"
            print("new version exact/latest: HTTP 200, new bytes verified")
            require_status(exact, 404)
            assert not await transport.exists(version)

    asyncio.run(run())


def test_concurrent_create_has_one_winner(provider: Provider) -> None:
    async def run() -> None:
        bucket = await provider.bucket()
        async with httpx.AsyncClient(timeout=20, trust_env=False) as client:
            transport = provider.transport(bucket, client)
            target = key()
            results = await asyncio.gather(
                *(
                    transport.create(target, f"candidate-{i}".encode(), "text/plain")
                    for i in range(8)
                ),
                return_exceptions=True,
            )
            assert sum(isinstance(result, ObjectVersion) for result in results) == 1
            assert sum(isinstance(result, ObjectConflict) for result in results) == 7

    asyncio.run(run())
