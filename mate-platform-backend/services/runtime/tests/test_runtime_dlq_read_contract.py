"""RED contract for the authoritative, tenant-bound Runtime DLQ read surface."""

from __future__ import annotations

import sys
from datetime import UTC, datetime
from pathlib import Path
from uuid import UUID

from fastapi.testclient import TestClient

PROJECT_ROOT = Path(__file__).resolve().parents[4]
BACKEND_SOURCE = PROJECT_ROOT / "mate-platform-backend" / "packages" / "mate-tech-orchestrator" / "src"
RUNTIME_SOURCE = PROJECT_ROOT / "mate-platform-backend" / "services" / "runtime"
PLATFORM_SOURCE = PROJECT_ROOT / "mate-platform-backend" / "packages" / "mate-platform" / "src"
KERNEL_SOURCE = PROJECT_ROOT / "mate-platform-backend" / "packages" / "mate-kernel" / "src"
for source in (BACKEND_SOURCE, RUNTIME_SOURCE, PLATFORM_SOURCE, KERNEL_SOURCE):
    if str(source) not in sys.path:
        sys.path.insert(0, str(source))

from mate_tech_orchestrator.api.app import create_app
from mate_tech_orchestrator.repositories.sql_store import (
    ValidatedRuntimeAuthenticationContext,
    VerifiedRuntimePrincipal,
)

TENANT = UUID("10000000-0000-0000-0000-000000000001")
HUMAN = UUID("10000000-0000-0000-0000-000000000002")
EMPLOYEE = UUID("10000000-0000-0000-0000-000000000003")


def _principal() -> VerifiedRuntimePrincipal:
    return VerifiedRuntimePrincipal._issue(
        ValidatedRuntimeAuthenticationContext._issue(
            type(
                "Assertion",
                (),
                {
                    "issuer": "https://auth.test",
                    "audience": "runtime",
                    "tenant_id": TENANT,
                    "human_id": HUMAN,
                    "employee_id": EMPLOYEE,
                    "correlation_id": UUID("10000000-0000-0000-0000-000000000004"),
                    "authorization_digest": "a" * 64,
                    "policy_watermark": "policy-1",
                    "relationship_watermark": "relationship-1",
                    "revocation_watermark": "revocation-1",
                },
            )()
        )
    )


class _ProjectionSource:
    def get_host_runtime_projection(self, host_session_id, principal):
        del host_session_id, principal
        raise AssertionError("projection is not part of this contract")

    def get_run_availability(self, run_id, principal):
        del run_id, principal
        return ()


class _RuntimeAuthority:
    def __init__(self, principal: VerifiedRuntimePrincipal) -> None:
        self.principal = principal
        self.calls: list[tuple[VerifiedRuntimePrincipal, int]] = []

    def list_dead_letter_queue(
        self, *, principal: VerifiedRuntimePrincipal, limit: int
    ) -> list[dict[str, object]]:
        assert principal is self.principal
        self.calls.append((principal, limit))
        return [
            {
                "dlq_event_id": "10000000-0000-0000-0000-000000000101",
                "tenant_id": str(TENANT),
                "inbox_event_id": "10000000-0000-0000-0000-000000000102",
                "event_id": "10000000-0000-0000-0000-000000000103",
                "event_type": "runtime.authority.changed.v1",
                "run_id": "10000000-0000-0000-0000-000000000104",
                "stream": "runtime-events",
                "stream_sequence": 7,
                "redacted_payload": {"resource": "employee_runs"},
                "failure_code": "HANDLER_POISON",
                "diagnostic_metadata": {"attempt": 3},
                "attempt_count": 3,
                "status": "PENDING",
                "replay_count": 0,
                "last_replay_id": None,
                "created_at": datetime.now(UTC),
                "replayed_at": None,
                "acknowledged_at": None,
            }
        ]


def test_runtime_dlq_read_is_typed_and_passes_verified_dual_subject() -> None:
    actor = _principal()
    authority = _RuntimeAuthority(actor)
    client = TestClient(
        create_app(
            projection_source=_ProjectionSource(),
            runtime_service=authority,
            principal=actor,
        )
    )

    response = client.get("/api/v1/runtime/dlq?limit=25")

    assert response.status_code == 200
    assert response.json()[0]["tenant_id"] == str(TENANT)
    assert response.json()[0]["status"] == "PENDING"
    assert authority.calls == [(actor, 25)]


def test_runtime_dlq_read_requires_verified_context_and_has_catalogue_operation() -> None:
    app = create_app(projection_source=_ProjectionSource(), runtime_service=object())
    paths = app.openapi()["paths"]

    operation = paths["/api/v1/runtime/dlq"]["get"]
    assert operation["operationId"] == "listRuntimeDeadLetterQueue"
    response_schema = operation["responses"]["200"]["content"]["application/json"]["schema"]
    assert response_schema["type"] == "array"
    assert response_schema["items"]["$ref"] == (
        "#/components/schemas/DeadLetterQueueEntry"
    )

    response = TestClient(app).get("/api/v1/runtime/dlq")
    assert response.status_code == 401
    assert response.json()["code"] == "AUTH_CONTEXT_REQUIRED"
