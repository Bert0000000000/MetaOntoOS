from __future__ import annotations

from dataclasses import dataclass
from uuid import UUID, uuid4

import sqlalchemy as sa
from conftest import verified_principal
from fastapi.testclient import TestClient
from mate_tech_orchestrator.api.app import create_app
from mate_tech_orchestrator.api.employees import PostgresEmployeeService
from mate_tech_orchestrator.repositories.sql_store import (
    ValidatedRuntimeAuthenticationContext,
    VerifiedRuntimePrincipal,
)
from sqlalchemy import Engine

TENANT = UUID("10000000-0000-0000-0000-000000000001")
HUMAN = UUID("10000000-0000-0000-0000-000000000002")
EMPLOYEE = UUID("10000000-0000-0000-0000-000000000003")


class ProjectionSource:
    def get_host_runtime_projection(self, host_session_id, principal):
        raise AssertionError("projection is not used by lifecycle route tests")

    def get_run_availability(self, run_id, principal):
        raise AssertionError("availability is not used by lifecycle route tests")

    def list_employee_projections(self, principal):
        raise AssertionError("projection is not used by lifecycle route tests")


def _principal() -> VerifiedRuntimePrincipal:
    assertion = type(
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
    return VerifiedRuntimePrincipal._issue(
        ValidatedRuntimeAuthenticationContext._issue(assertion)
    )


@dataclass(frozen=True)
class Definition:
    id: UUID
    tenant_id: UUID
    definition_key: str
    name: str
    state: str = "DRAFT"
    state_version: int = 0
    fact_digest: str = "1" * 64


@dataclass(frozen=True)
class Version:
    id: UUID
    tenant_id: UUID
    employee_definition_id: UUID
    version_number: int
    state: str = "DRAFT"
    state_version: int = 0
    digest: str = "2" * 64
    package_digest: str = "3" * 64
    capabilities: frozenset[str] = frozenset({"orders.read"})
    model_policy_digest: str = "4" * 64
    knowledge_policy_digest: str = "5" * 64
    memory_policy_digest: str = "6" * 64
    capability_catalog_digest: str = "7" * 64
    previous_version_id: UUID | None = None


class EmployeeServiceStub:
    def __init__(self) -> None:
        self.calls: list[tuple[str, object, object]] = []
        self.definition = Definition(uuid4(), TENANT, "orders-agent", "Orders agent")
        self.version = Version(uuid4(), TENANT, self.definition.id, 1)

    def create_definition(self, **values: object) -> Definition:
        self.calls.append(("create_definition", values, values["principal"]))
        return self.definition

    def create_version(self, **values: object) -> Version:
        self.calls.append(("create_version", values, values["principal"]))
        return self.version

    def publish(self, **values: object) -> Version:
        self.calls.append(("publish", values, values["principal"]))
        return Version(**{**self.version.__dict__, "state": "PUBLISHED", "state_version": 1})


def _app(service: EmployeeServiceStub):
    return create_app(
        projection_source=ProjectionSource(),
        employee_service=service,
        principal=_principal(),
    )


def test_definition_create_requires_create_precondition_and_idempotency() -> None:
    service = EmployeeServiceStub()
    client = TestClient(_app(service))
    body = {"definition_key": "orders-agent", "name": "Orders agent"}

    missing = client.post("/api/v1/employees", json=body)
    assert missing.status_code == 412
    assert missing.json()["code"] == "EXPECTED_VERSION_REQUIRED"

    created = client.post(
        "/api/v1/employees",
        json=body,
        headers={"If-Match": "*", "Idempotency-Key": "definition-1"},
    )
    assert created.status_code == 201
    assert created.json()["tenant_id"] == str(TENANT)
    assert service.calls[0][0] == "create_definition"
    assert service.calls[0][1]["idempotency_key"] == "definition-1"
    assert service.calls[0][1]["principal"].tenant_id == TENANT


def test_version_create_and_publish_forward_expected_version_and_server_principal() -> None:
    service = EmployeeServiceStub()
    client = TestClient(_app(service))
    definition_id = service.definition.id
    body = {
        "version_number": 1,
        "capabilities": ["orders.read"],
        "package_digest": "3" * 64,
        "model_policy_digest": "4" * 64,
        "knowledge_policy_digest": "5" * 64,
        "memory_policy_digest": "6" * 64,
        "capability_catalog_digest": "7" * 64,
    }
    response = client.post(
        f"/api/v1/employees/{definition_id}/versions",
        json=body,
        headers={"If-Match": "*", "Idempotency-Key": "version-1"},
    )
    assert response.status_code == 201
    assert service.calls[-1][1]["definition_id"] == definition_id
    assert service.calls[-1][1]["idempotency_key"] == "version-1"

    published = client.post(
        f"/api/v1/employees/versions/{service.version.id}:publish",
        headers={"If-Match": "0", "Idempotency-Key": "publish-1"},
    )
    assert published.status_code == 200
    assert service.calls[-1][0] == "publish"
    assert service.calls[-1][1]["expected_state_version"] == 0
    assert service.calls[-1][1]["principal"].employee_id == EMPLOYEE


def test_employee_mutation_routes_fail_closed_when_authority_is_not_bound() -> None:
    client = TestClient(
        create_app(projection_source=ProjectionSource(), principal=_principal())
    )
    response = client.post(
        "/api/v1/employees",
        json={"definition_key": "orders-agent", "name": "Orders agent"},
        headers={"If-Match": "*", "Idempotency-Key": "definition-1"},
    )
    assert response.status_code == 503
    assert response.json()["code"] == "EMPLOYEE_AUTHORITY_UNAVAILABLE"


def test_real_postgres_employee_api_commits_fact_and_outbox_atomically(
    live_engine: Engine,
) -> None:
    with live_engine.begin() as connection:
        principal = verified_principal(connection)

    app = create_app(
        projection_source=ProjectionSource(),
        employee_service=PostgresEmployeeService(live_engine),
        principal=principal,
    )
    key = f"api-live-{uuid4().hex}"
    response = TestClient(app).post(
        "/api/v1/employees",
        json={"definition_key": key, "name": "Live API employee"},
        headers={"If-Match": "*", "Idempotency-Key": f"{key}-idempotency"},
    )
    assert response.status_code == 201, response.text
    definition_id = UUID(response.json()["id"])

    with live_engine.connect() as connection:
        row = connection.execute(
            sa.text(
                "SELECT definition_key, tenant_id FROM employee_definitions "
                "WHERE id = :id"
            ),
            {"id": definition_id},
        ).mappings().one()
        event = connection.execute(
            sa.text(
                "SELECT event_type, payload->>'resource_table' AS resource_table, "
                "payload->>'resource_id' AS resource_id, tenant_id "
                "FROM outbox_events WHERE tenant_id = :tenant_id "
                "AND payload->>'resource_id' = :resource_id"
            ),
            {"tenant_id": TENANT, "resource_id": str(definition_id)},
        ).mappings().one()

    assert row["definition_key"] == key
    assert row["tenant_id"] == TENANT
    assert event["event_type"] == "employee.authority.changed.v1"
    assert event["resource_table"] == "employee_definitions"
    assert event["resource_id"] == str(definition_id)
    assert event["tenant_id"] == TENANT
