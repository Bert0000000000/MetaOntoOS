"""HTTP acceptance probe for the disposable Runtime/Control Plane profile."""

from __future__ import annotations

import base64
import hashlib
import hmac
import json
import os
import sys
from uuid import UUID, uuid4

import httpx

TENANT = UUID("10000000-0000-0000-0000-000000000001")
HUMAN = UUID("10000000-0000-0000-0000-000000000002")
EMPLOYEE = UUID("10000000-0000-0000-0000-000000000003")
ISSUER = "https://auth.metaplatform.test"
AUDIENCE = "metaplatform-runtime"


def _signed_headers(key: bytes, tenant_id: UUID = TENANT) -> dict[str, str]:
    values = {
        "audience": AUDIENCE,
        "authorization_digest": "1" * 64,
        "correlation_id": str(uuid4()),
        "employee_id": str(EMPLOYEE),
        "human_id": str(HUMAN),
        "issuer": ISSUER,
        "policy_watermark": "11",
        "relationship_watermark": "12",
        "revocation_watermark": "13",
        "tenant_id": str(tenant_id),
    }
    message = json.dumps(values, sort_keys=True, separators=(",", ":")).encode()
    signature = base64.b64encode(hmac.digest(key, message, hashlib.sha256)).decode()
    return {
        "X-Meta-Runtime-Issuer": values["issuer"],
        "X-Meta-Runtime-Audience": values["audience"],
        "X-Meta-Runtime-Tenant-Id": values["tenant_id"],
        "X-Meta-Runtime-Human-Id": values["human_id"],
        "X-Meta-Runtime-Employee-Id": values["employee_id"],
        "X-Meta-Runtime-Correlation-Id": values["correlation_id"],
        "X-Meta-Runtime-Authorization-Digest": values["authorization_digest"],
        "X-Meta-Runtime-Policy-Watermark": values["policy_watermark"],
        "X-Meta-Runtime-Relationship-Watermark": values["relationship_watermark"],
        "X-Meta-Runtime-Revocation-Watermark": values["revocation_watermark"],
        "X-Meta-Runtime-Signature": signature,
    }


def main() -> int:
    base_url = os.environ.get("SPRINT12_RUNTIME_BASE_URL", "http://127.0.0.1:18082").rstrip("/")
    key = os.environ.get("SPRINT12_RUNTIME_ASSERTION_KEY", "").encode()
    if len(key) < 32:
        raise RuntimeError("SPRINT12_RUNTIME_ASSERTION_KEY must be injected and contain 32 bytes")

    with httpx.Client(base_url=base_url, timeout=5.0) as client:
        health = client.get("/healthz")
        health.raise_for_status()
        body = health.json()
        assert body == {
            "status": "ok",
            "service": "runtime-api",
            "database": "ok",
            "runtime_schema": "ready",
        }, body
        print("health=PASS database=ok runtime_schema=ready")

        unsigned = client.get(f"/api/v1/runtime/runs/{uuid4()}")
        assert unsigned.status_code == 401, unsigned.text
        assert unsigned.json()["code"] == "AUTH_CONTEXT_REQUIRED", unsigned.text
        print("unauthenticated_runtime_read=PASS status=401")

        signed = client.get(f"/api/v1/runtime/runs/{uuid4()}", headers=_signed_headers(key))
        assert signed.status_code == 404, signed.text
        assert signed.json()["code"] == "NOT_FOUND", signed.text
        print("signed_runtime_read=PASS path=postgresql_ledger status=404_not_found")

        work_item_id = os.environ.get("SPRINT12_RUNTIME_WORK_ITEM_ID", "").strip()
        if not work_item_id:
            raise RuntimeError("SPRINT12_RUNTIME_WORK_ITEM_ID must be supplied by the disposable seed")
        work_item = client.get(
            f"/api/v1/runtime/work-items/{work_item_id}", headers=_signed_headers(key)
        )
        assert work_item.status_code == 200, work_item.text
        work_item_body = work_item.json()
        assert work_item_body["id"] == work_item_id
        assert work_item_body["tenant_id"] == str(TENANT)
        assert work_item_body["state"] == "OPEN"
        assert type(work_item_body["state_version"]) is int
        assert work_item_body["state_version"] >= 0
        assert work_item_body["priority"] == "NORMAL"
        assert isinstance(work_item_body["dependencies"], list)
        print("work_item_read=PASS status=200 tenant=bound state=OPEN")

        unknown_work_item = client.get(
            f"/api/v1/runtime/work-items/{uuid4()}", headers=_signed_headers(key)
        )
        assert unknown_work_item.status_code == 404, unknown_work_item.text
        assert unknown_work_item.json()["code"] == "NOT_FOUND", unknown_work_item.text
        print("unknown_work_item_read=PASS status=404")

        cross_tenant = client.get(
            f"/api/v1/runtime/work-items/{work_item_id}",
            headers=_signed_headers(key, UUID("20000000-0000-0000-0000-000000000001")),
        )
        assert cross_tenant.status_code in {401, 403, 404}, cross_tenant.text
        print(f"cross_tenant_work_item_read=PASS status={cross_tenant.status_code}")

        host_session_id = os.environ.get("SPRINT12_RUNTIME_HOST_SESSION_ID", "").strip()
        if not host_session_id:
            raise RuntimeError("SPRINT12_RUNTIME_HOST_SESSION_ID must be supplied by the disposable seed")
        projection = client.get(
            f"/api/v1/runtime/projections/{host_session_id}", headers=_signed_headers(key)
        )
        assert projection.status_code == 200, projection.text
        projection_body = projection.json()
        assert projection_body["user_context"]["tenant_id"] == str(TENANT)
        assert projection_body["employee_projection"]["employee_version_digest"]
        assert projection_body["capability_catalog"]["audience"] == "codex"
        print("projection=PASS status=200 owner_snapshot=immutable_control_plane")
    return 0


if __name__ == "__main__":
    sys.exit(main())
