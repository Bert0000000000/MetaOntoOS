from __future__ import annotations

import base64
import hmac
import json
import sys
from pathlib import Path
from uuid import UUID, uuid4

import pytest
from fastapi.testclient import TestClient

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from mate_tech_orchestrator.runtime.projections import ProjectionAuthorityUnavailable
from runtime_server import (
    DatabaseProjectionSource,
    RuntimeAssertionHeaders,
    create_runtime_app,
    parse_runtime_assertion,
)

AUTH_KEY = b"runtime-docker-e2e-key-material-32"
ISSUER = "https://auth.metaplatform.test"
AUDIENCE = "metaplatform-runtime"
TENANT = UUID("10000000-0000-0000-0000-000000000001")
HUMAN = UUID("10000000-0000-0000-0000-000000000002")
EMPLOYEE = UUID("10000000-0000-0000-0000-000000000003")


def _headers() -> RuntimeAssertionHeaders:
    values = {
        "issuer": ISSUER,
        "audience": AUDIENCE,
        "tenant_id": TENANT,
        "human_id": HUMAN,
        "employee_id": EMPLOYEE,
        "correlation_id": uuid4(),
        "authorization_digest": "1" * 64,
        "policy_watermark": "11",
        "relationship_watermark": "12",
        "revocation_watermark": "13",
    }
    message_values = {
        **values,
        "tenant_id": str(values["tenant_id"]),
        "human_id": str(values["human_id"]),
        "employee_id": str(values["employee_id"]),
        "correlation_id": str(values["correlation_id"]),
    }
    message = json.dumps(message_values, sort_keys=True, separators=(",", ":")).encode()
    values["signature"] = base64.b64encode(hmac.digest(AUTH_KEY, message, "sha256")).decode()
    return RuntimeAssertionHeaders.model_validate(values)


def test_runtime_assertion_is_closed_and_hmac_verified() -> None:
    assertion = parse_runtime_assertion(
        _headers(),
        verification_key=AUTH_KEY,
        trusted_issuer=ISSUER,
        trusted_audience=AUDIENCE,
    )

    assert assertion.tenant_id == TENANT
    assert assertion.audience == AUDIENCE


def test_runtime_assertion_rejects_forged_signature() -> None:
    headers = _headers().model_copy(update={"signature": base64.b64encode(b"forged").decode()})

    with pytest.raises(ValueError, match="invalid Runtime assertion"):
        parse_runtime_assertion(
            headers,
            verification_key=AUTH_KEY,
            trusted_issuer=ISSUER,
            trusted_audience=AUDIENCE,
        )


def test_runtime_assertion_rejects_trusted_boundary_mismatch_before_database_access() -> None:
    values = _headers().model_dump()
    values["issuer"] = "https://attacker.invalid"
    message_values = {
        **values,
        "tenant_id": str(values["tenant_id"]),
        "human_id": str(values["human_id"]),
        "employee_id": str(values["employee_id"]),
        "correlation_id": str(values["correlation_id"]),
    }
    values["signature"] = base64.b64encode(
        hmac.digest(
            AUTH_KEY,
            json.dumps(message_values, sort_keys=True, separators=(",", ":")).encode(),
            "sha256",
        )
    ).decode()
    headers = RuntimeAssertionHeaders.model_validate(values)

    with pytest.raises(ValueError, match="invalid Runtime assertion"):
        parse_runtime_assertion(
            headers,
            verification_key=AUTH_KEY,
            trusted_issuer=ISSUER,
            trusted_audience=AUDIENCE,
        )


def test_runtime_app_exposes_database_health_and_requires_runtime_assertion() -> None:
    class Connection:
        def __enter__(self):
            return self

        def __exit__(self, *_args):
            return None

        def execute(self, statement):
            del statement
            return type("Result", (), {"scalar_one": lambda _self: True})()

    class Engine:
        def connect(self):
            return Connection()

    client = TestClient(create_runtime_app(engine=Engine(), verification_key=AUTH_KEY))

    health = client.get("/healthz")
    assert health.status_code == 200
    assert health.json() == {
        "status": "ok",
        "service": "runtime-api",
        "database": "ok",
        "runtime_schema": "ready",
    }

    response = client.get(f"/api/v1/runtime/projections/{uuid4()}")
    assert response.status_code == 401
    assert response.json()["code"] == "AUTH_CONTEXT_REQUIRED"


def test_database_projection_source_requires_explicit_control_plane_owner_adapter() -> None:
    class Connection:
        def __enter__(self):
            return self

        def __exit__(self, *_args):
            return None

        def execute(self, *_args, **_kwargs):
            raise AssertionError("Runtime must not query ledger without an owner adapter")

        def exec_driver_sql(self, *_args, **_kwargs):
            raise AssertionError("Runtime must not query ledger without an owner adapter")

    class Engine:
        def begin(self):
            return Connection()

    source = DatabaseProjectionSource(Engine())

    with pytest.raises(
        ProjectionAuthorityUnavailable,
        match="Control Plane projection owner adapter is not configured",
    ):
        source.get_host_runtime_projection(uuid4(), object())
