from __future__ import annotations

from datetime import UTC, datetime, timedelta
from decimal import Decimal
from uuid import UUID, uuid4

from fastapi.testclient import TestClient
from mate_kernel.runtime.contracts import BusinessSession, EmployeeRun
from mate_tech_orchestrator.api.app import create_app
from mate_tech_orchestrator.repositories.sql_models import WorkItemRecord
from mate_tech_orchestrator.repositories.sql_store import (
    ValidatedRuntimeAuthenticationContext,
    VerifiedRuntimePrincipal,
)

TENANT = UUID("10000000-0000-0000-0000-000000000001")
HUMAN = UUID("10000000-0000-0000-0000-000000000002")
EMPLOYEE = UUID("10000000-0000-0000-0000-000000000003")
SESSION = UUID("10000000-0000-0000-0000-000000000004")
WORK_ITEM = UUID("10000000-0000-0000-0000-000000000005")
EMPLOYEE_INSTANCE = UUID("10000000-0000-0000-0000-000000000006")
EMPLOYEE_VERSION = UUID("10000000-0000-0000-0000-000000000007")
ASSIGNMENT = UUID("10000000-0000-0000-0000-000000000008")
NOW = datetime.now(UTC)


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
                    "correlation_id": uuid4(),
                    "authorization_digest": "a" * 64,
                    "policy_watermark": "policy-1",
                    "relationship_watermark": "relationship-1",
                    "revocation_watermark": "revocation-1",
                },
            )()
        )
    )


class ProjectionSource:
    def get_host_runtime_projection(self, host_session_id, principal):
        del host_session_id, principal
        raise AssertionError("projection is not part of this API contract test")

    def get_run_availability(self, run_id, principal):
        del run_id, principal
        return ()


class RuntimeApiStub:
    """Contract spy: the route must pass the sealed principal to the authority."""

    def __init__(self, principal: VerifiedRuntimePrincipal) -> None:
        self.principal = principal
        self.calls: list[tuple[str, dict[str, object]]] = []
        self.run = EmployeeRun(
            id=uuid4(),
            tenant_id=str(TENANT),
            business_session_id=SESSION,
            work_item_id=WORK_ITEM,
            human_id=str(HUMAN),
            employee_id=str(EMPLOYEE),
            employee_version_digest="b" * 64,
            assignment_digest="c" * 64,
            ontology_digest="d" * 64,
            model_policy_digest="e" * 64,
            knowledge_policy_digest="f" * 64,
            memory_policy_digest="0" * 64,
            capability_catalog_digest="1" * 64,
            authorization_digest="a" * 64,
            configuration_digest="2" * 64,
            policy_watermark="policy-1",
            relationship_watermark="relationship-1",
            revocation_watermark="revocation-1",
            state="RUNNING",
            state_version=0,
            lease_epoch=0,
            scopes=frozenset({"orders.read"}),
            budget=Decimal(10),
            deadline=NOW + timedelta(minutes=10),
        )

    def create_business_session(self, **values: object) -> BusinessSession:
        self._record("create_business_session", values)
        return BusinessSession(
            id=SESSION,
            tenant_id=str(TENANT),
            created_by_human_id=str(HUMAN),
            state="OPEN",
            state_version=0,
            created_at=NOW,
        )

    def create_work_item(self, **values: object) -> WorkItemRecord:
        self._record("create_work_item", values)
        return WorkItemRecord(
            id=WORK_ITEM,
            tenant_id=TENANT,
            business_session_id=values["business_session_id"],  # type: ignore[arg-type]
            state="OPEN",
            state_version=0,
            assigned_employee_instance_id=None,
            scopes=frozenset(values["scopes"]),  # type: ignore[arg-type]
            budget=Decimal(str(values["budget"])),
            deadline=values["deadline"],  # type: ignore[arg-type]
        )

    def create_run(self, **values: object) -> EmployeeRun:
        self._record("create_run", values)
        return self.run

    def get_run(self, run_id: UUID, principal: object) -> EmployeeRun:
        assert principal is self.principal
        assert run_id == self.run.id
        return self.run

    def _record(self, name: str, values: dict[str, object]) -> None:
        assert values["principal"] is self.principal
        self.calls.append((name, values))


def _app() -> tuple[TestClient, RuntimeApiStub]:
    actor = _principal()
    runtime = RuntimeApiStub(actor)
    return (
        TestClient(
            create_app(
                projection_source=ProjectionSource(),
                runtime_service=runtime,
                principal=actor,
            )
        ),
        runtime,
    )


def test_business_session_create_requires_header_and_delegates_authority() -> None:
    client, runtime = _app()
    request = {
        "session_key": "session-1",
        "user_context_projection_digest": "a" * 64,
        "idempotency_key": "session-create-1",
    }

    missing = client.post("/api/v1/runtime/sessions", json=request)
    assert missing.status_code == 412
    assert runtime.calls == []

    created = client.post(
        "/api/v1/runtime/sessions",
        json=request,
        headers={"Idempotency-Key": "session-create-1"},
    )
    assert created.status_code == 201
    assert created.json()["id"] == str(SESSION)
    assert runtime.calls[0][0] == "create_business_session"


def test_work_item_create_binds_session_and_idempotency_key() -> None:
    client, runtime = _app()
    response = client.post(
        "/api/v1/runtime/work-items",
        json={
            "business_session_id": str(SESSION),
            "work_item_key": "work-1",
            "scopes": ["orders.read"],
            "budget": 10,
            "deadline": (NOW + timedelta(minutes=5)).isoformat(),
            "idempotency_key": "work-create-1",
        },
        headers={"Idempotency-Key": "work-create-1"},
    )
    assert response.status_code == 201
    assert response.json()["id"] == str(WORK_ITEM)
    assert runtime.calls[0][1]["business_session_id"] == SESSION


def test_employee_run_create_and_read_use_runtime_authority() -> None:
    client, runtime = _app()
    body = {
        "run_key": "run-1",
        "business_session_id": str(SESSION),
        "work_item_id": str(WORK_ITEM),
        "employee_instance_id": str(EMPLOYEE_INSTANCE),
        "employee_version_id": str(EMPLOYEE_VERSION),
        "employee_version_digest": "b" * 64,
        "assignment_id": str(ASSIGNMENT),
        "assignment_digest": "c" * 64,
        "ontology_digest": "d" * 64,
        "model_policy_digest": "e" * 64,
        "knowledge_policy_digest": "f" * 64,
        "memory_policy_digest": "0" * 64,
        "capability_catalog_digest": "1" * 64,
        "configuration_digest": "2" * 64,
        "scopes": ["orders.read"],
        "budget": 10,
        "deadline": (NOW + timedelta(minutes=10)).isoformat(),
        "idempotency_key": "run-create-1",
    }
    created = client.post(
        "/api/v1/runtime/runs",
        json=body,
        headers={"Idempotency-Key": "run-create-1"},
    )
    assert created.status_code == 201
    assert runtime.calls[0][0] == "create_run"

    loaded = client.get(f"/api/v1/runtime/runs/{runtime.run.id}")
    assert loaded.status_code == 200
    assert loaded.json()["id"] == str(runtime.run.id)


def test_runtime_create_fails_closed_without_verified_principal() -> None:
    app = create_app(projection_source=ProjectionSource(), runtime_service=object())
    response = TestClient(app).post(
        "/api/v1/runtime/sessions",
        json={
            "session_key": "session-1",
            "user_context_projection_digest": "a" * 64,
            "idempotency_key": "session-create-1",
        },
        headers={"Idempotency-Key": "session-create-1"},
    )
    assert response.status_code == 401
    assert response.json()["code"] == "AUTH_CONTEXT_REQUIRED"


def test_runtime_create_routes_match_catalogue_operation_ids() -> None:
    client, _runtime = _app()
    paths = client.app.openapi()["paths"]

    assert paths["/api/v1/runtime/sessions"]["post"]["operationId"] == (
        "createBusinessSession"
    )
    assert paths["/api/v1/runtime/work-items"]["post"]["operationId"] == (
        "createWorkItem"
    )
    assert paths["/api/v1/runtime/runs"]["post"]["operationId"] == (
        "createEmployeeRun"
    )
    assert paths["/api/v1/runtime/runs/{run_id}"]["get"]["operationId"] == (
        "getEmployeeRun"
    )
