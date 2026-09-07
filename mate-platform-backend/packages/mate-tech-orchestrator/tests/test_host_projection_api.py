from __future__ import annotations

from datetime import UTC, datetime, timedelta
from decimal import Decimal
from uuid import UUID, uuid4

import pytest
from fastapi.testclient import TestClient
from mate_kernel.control_plane.contracts import (
    BootstrapSubject,
    BoundUserContextProjection,
    EffectiveContext,
)
from mate_kernel.runtime.contracts import (
    CapabilityAvailabilityProjection,
    CapabilityCatalog,
    CapabilityDescriptor,
    EmployeeProjection,
    EmployeeRun,
    HostRuntimeProjection,
    SubRun,
)
from mate_tech_orchestrator.api.app import create_app
from mate_tech_orchestrator.repositories.sql_store import (
    ValidatedRuntimeAuthenticationContext,
    VerifiedRuntimePrincipal,
)
from mate_tech_orchestrator.runtime.projections import PostgresProjectionSource

TENANT = UUID("10000000-0000-0000-0000-000000000001")
HUMAN = UUID("10000000-0000-0000-0000-000000000002")
EMPLOYEE = UUID("10000000-0000-0000-0000-000000000003")
HOST = UUID("10000000-0000-0000-0000-000000000004")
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


def _projection() -> HostRuntimeProjection:
    expires_at = NOW + timedelta(minutes=5)
    user = BoundUserContextProjection.issue(
        BootstrapSubject(
            tenant_id=str(TENANT),
            human_id=str(HUMAN),
            host_instance_id=str(HOST),
            audience="codex",
            policy_watermark="policy-1",
        ),
        EffectiveContext(display_name="Human", preference={"theme": "dark"}),
        expires_at,
        relationship_watermark="relationship-1",
        config_watermark="config-1",
        revocation_watermark="revocation-1",
    )
    employee = EmployeeProjection.issue(
        tenant_id=str(TENANT),
        employee_id=str(EMPLOYEE),
        employee_version_digest="b" * 64,
        package_digest="c" * 64,
        policy_digest="d" * 64,
        knowledge_scope_digest="e" * 64,
        allowed_catalog_ids=("catalog-1",),
        audience="codex",
        expires_at=expires_at,
    )
    capability = CapabilityDescriptor(
        capability_id="orders.read",
        display_name="Read orders",
        description="Read order data",
        invocation_kind="READ_ONLY",
        input_schema_digest="f" * 64,
        output_schema_digest="0" * 64,
    )
    catalog = CapabilityCatalog.issue(
        tenant_id=str(TENANT),
        catalog_id="catalog-1",
        employee_version_digest="b" * 64,
        capabilities=(capability,),
        source_watermark="source-1",
        audience="codex",
        expires_at=expires_at,
    )
    availability = CapabilityAvailabilityProjection.issue(
        status="ACTIONS_PAUSED",
        capability_id="orders.read",
        message="能力暂不可用",
        next_step="等待授权恢复后继续执行",
        source_watermark="source-1",
        recovery_notification_ref="recovery-1",
    )
    return HostRuntimeProjection(
        user_context=user,
        employee_projection=employee,
        capability_catalog=catalog,
        availability=(availability,),
    )


class ProjectionSource:
    def __init__(self) -> None:
        self.stale = False
        self.value = _projection()

    def get_host_runtime_projection(self, host_session_id, principal):
        del host_session_id, principal
        if self.stale:
            from mate_tech_orchestrator.runtime.projections import ProjectionStale

            raise ProjectionStale("policy watermark advanced")
        return self.value

    def get_run_availability(self, run_id, principal):
        del run_id, principal
        return self.value.availability


def test_projection_contains_only_fixed_minimums_and_invalidates_after_policy_change() -> None:
    source = ProjectionSource()
    app = create_app(projection_source=source, principal=_principal())
    client = TestClient(app)

    first = client.get(f"/api/v1/runtime/projections/{HOST}")
    assert first.status_code == 200
    assert set(first.json()) == {
        "user_context",
        "employee_projection",
        "capability_catalog",
        "availability",
    }

    source.stale = True
    denied = client.get(f"/api/v1/runtime/projections/{HOST}")
    assert denied.status_code == 409
    assert denied.json()["code"] == "PROJECTION_STALE"


def test_availability_hides_dependency_name_but_preserves_recovery_path() -> None:
    source = ProjectionSource()
    app = create_app(projection_source=source, principal=_principal())
    response = TestClient(app).get(f"/api/v1/runtime/runs/{uuid4()}/availability")

    assert response.status_code == 200
    assert response.json()["status"] == "ACTIONS_PAUSED"
    assert "postgres" not in response.text.lower()
    assert response.json()["next_step"] == "等待授权恢复后继续执行"


def test_projection_requires_server_verified_principal() -> None:
    app = create_app(projection_source=ProjectionSource())
    response = TestClient(app).get(f"/api/v1/runtime/projections/{HOST}")
    assert response.status_code == 401
    assert response.json()["code"] == "AUTH_CONTEXT_REQUIRED"


class _ControlPlaneProjectionReader:
    def __init__(self, projection: HostRuntimeProjection) -> None:
        self.projection = projection

    def get_user_context(self, **_values: object):
        return self.projection.user_context

    def get_capability_catalog(self, **_values: object):
        return self.projection.capability_catalog


class _Result:
    def __init__(self, row: dict[str, object] | None) -> None:
        self._row = row

    def mappings(self):
        return self

    def one_or_none(self):
        return self._row

    def all(self):
        return [self._row] if self._row is not None else []


class _Connection:
    def __init__(self, row: dict[str, object]) -> None:
        self.row = row
        self.statements: list[str] = []

    def execute(self, statement, _parameters=None):
        self.statements.append(getattr(statement, "text", str(statement)))
        return _Result(self.row)

    def exec_driver_sql(self, statement: str):
        self.statements.append(statement)
        return _Result(self.row)


def test_postgres_projection_source_requires_explicit_control_plane_owner() -> None:
    with pytest.raises(TypeError, match="Control Plane projection reader"):
        PostgresProjectionSource(_Connection({}))


class RuntimeStub:
    def __init__(self, principal: VerifiedRuntimePrincipal) -> None:
        self.run = EmployeeRun(
            id=uuid4(),
            tenant_id=str(TENANT),
            business_session_id=uuid4(),
            work_item_id=uuid4(),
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
            state_version=3,
            lease_epoch=2,
            scopes=frozenset({"orders.read"}),
            budget=Decimal(10),
            deadline=NOW + timedelta(minutes=10),
        )
        self.calls: list[tuple[UUID, str]] = []
        self.principal = principal

    def get_run(self, run_id: UUID, principal: object) -> EmployeeRun:
        assert principal is self.principal
        assert run_id == self.run.id
        return self.run

    def create_subrun(self, parent, request, principal):
        assert parent is self.run
        assert principal is self.principal
        self.calls.append((parent.id, request.idempotency_key))
        return SubRun(
            id=uuid4(),
            tenant_id=str(TENANT),
            root_run_id=parent.id,
            parent_run_id=parent.id,
            employee_id=request.employee_id,
            employee_version_digest=request.employee_version_digest,
            scopes=request.scopes,
            budget=request.budget,
            deadline=request.deadline,
            delegation_chain=(parent.employee_id,),
            delegation_depth=1,
            idempotency_key=request.idempotency_key,
        )

    def transition_run(self, run_id, expected_state_version, command, principal):
        assert principal is self.principal
        assert run_id == self.run.id
        assert expected_state_version == self.run.state_version
        assert command.kind == "resume"
        return self.run


def test_delegation_requires_idempotency_and_delegates_to_runtime_authority() -> None:
    actor = _principal()
    runtime = RuntimeStub(actor)
    app = create_app(
        projection_source=ProjectionSource(), runtime_service=runtime, principal=actor
    )
    request = {
        "employee_id": "employee-child",
        "employee_version_digest": "3" * 64,
        "scopes": ["orders.read"],
        "budget": 1,
        "deadline": (NOW + timedelta(minutes=1)).isoformat(),
        "idempotency_key": "delegate-1",
    }
    client = TestClient(app)
    missing = client.post(
        f"/api/v1/runtime/runs/{runtime.run.id}/subruns",
        json=request,
        headers={"If-Match": "3"},
    )
    assert missing.status_code == 412
    created = client.post(
        f"/api/v1/runtime/runs/{runtime.run.id}/subruns",
        json=request,
        headers={"If-Match": "3", "Idempotency-Key": "delegate-1"},
    )
    assert created.status_code == 201
    assert runtime.calls == [(runtime.run.id, "delegate-1")]


def test_transition_route_preserves_sealed_principal_for_runtime_authority() -> None:
    actor = _principal()
    runtime = RuntimeStub(actor)
    app = create_app(
        projection_source=ProjectionSource(), runtime_service=runtime, principal=actor
    )
    client = TestClient(app)
    response = client.post(
        f"/api/v1/runtime/runs/{runtime.run.id}:resume",
        json={"kind": "resume", "idempotency_key": "resume-1", "lease_epoch": 2},
        headers={"If-Match": str(runtime.run.state_version), "Idempotency-Key": "resume-1"},
    )

    assert response.status_code == 200
