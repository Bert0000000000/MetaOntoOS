from __future__ import annotations

from datetime import UTC, datetime, timedelta
from decimal import Decimal
from uuid import UUID, uuid4

import pytest
from fastapi.testclient import TestClient
from mate_kernel.runtime.contracts import (
    BusinessSession,
    EmployeeRun,
    LeaseToken,
    RunCheckpoint,
    RuntimeContractError,
    SubRun,
    WorkItemDependency,
)
from mate_tech_orchestrator.api.app import create_app
from mate_tech_orchestrator.repositories.sql_models import (
    WorkItemImpactReport,
    WorkItemRecord,
)
from mate_tech_orchestrator.repositories.sql_store import (
    RuntimeRepositoryAuthorityError,
    ValidatedRuntimeAuthenticationContext,
    VerifiedRuntimePrincipal,
)
from mate_tech_orchestrator.runtime.repository import RuntimeRepository
from mate_tech_orchestrator.runtime.service import RuntimeService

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
        self.lease = LeaseToken(
            lease_id=uuid4(),
            run_id=self.run.id,
            host_session_id=uuid4(),
            epoch=1,
            issued_at=NOW,
            expires_at=NOW + timedelta(minutes=30),
        )
        self.checkpoint = RunCheckpoint(
            id=uuid4(),
            tenant_id=str(TENANT),
            run_id=self.run.id,
            sequence=1,
            state_ref="artifact://checkpoint-1",
            state_digest="d" * 64,
            employee_version_digest="b" * 64,
            authorization_digest="a" * 64,
            created_at=NOW,
        )
        self.subrun = SubRun(
            id=uuid4(),
            tenant_id=str(TENANT),
            root_run_id=self.run.id,
            parent_run_id=self.run.id,
            employee_id="delegated-employee",
            employee_version_digest="b" * 64,
            scopes=frozenset({"orders.read"}),
            budget=Decimal(5),
            deadline=NOW + timedelta(minutes=5),
            delegation_chain=(str(EMPLOYEE),),
            delegation_depth=1,
            idempotency_key="delegate-read-1",
        )
        self.work_item = WorkItemRecord(
            id=WORK_ITEM,
            tenant_id=TENANT,
            business_session_id=SESSION,
            state="OPEN",
            state_version=3,
            assigned_employee_instance_id=EMPLOYEE_INSTANCE,
            scopes=frozenset({"orders.read"}),
            budget=Decimal(10),
            deadline=NOW + timedelta(minutes=5),
            priority="HIGH",
            dependencies=(
                WorkItemDependency(
                    id=UUID("10000000-0000-0000-0000-000000000010"),
                    tenant_id=str(TENANT),
                    business_session_id=SESSION,
                    work_item_id=WORK_ITEM,
                    depends_on_work_item_id=UUID("10000000-0000-0000-0000-000000000011"),
                    state="CLOSED",
                    satisfied=True,
                    fact_digest="e" * 64,
                ),
            ),
        )
        self.impact_report = WorkItemImpactReport(
            work_item_id=WORK_ITEM,
            tenant_id=TENANT,
            business_session_id=SESSION,
            state="OPEN",
            state_version=3,
            fact_digest="f" * 64,
            active_run_count=0,
            dependency_digests=("e" * 64,),
            reverse_dependency_digests=(),
            blockers=(),
            retention_implications=("WORK_ITEM_FACT_RETAINED",),
            recovery_implications=("REPLAY_FROM_LIFECYCLE_COMMAND_LEDGER",),
            impact_report_digest="a" * 64,
        )
        self.retire_error_code: str | None = None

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
            priority=values["priority"],  # type: ignore[arg-type]
            dependencies=(),
        )

    def update_work_item(self, **values: object) -> WorkItemRecord:
        self._record("update_work_item", values)
        return WorkItemRecord(
            id=self.work_item.id,
            tenant_id=self.work_item.tenant_id,
            business_session_id=self.work_item.business_session_id,
            state=self.work_item.state,
            state_version=self.work_item.state_version + 1,
            assigned_employee_instance_id=values.get(
                "assigned_employee_instance_id",
                self.work_item.assigned_employee_instance_id,
            ),  # type: ignore[arg-type]
            scopes=frozenset(values.get("scopes", self.work_item.scopes)),  # type: ignore[arg-type]
            budget=Decimal(str(values.get("budget", self.work_item.budget))),
            deadline=values.get("deadline", self.work_item.deadline),  # type: ignore[arg-type]
            priority=values.get("priority", self.work_item.priority),  # type: ignore[arg-type]
            dependencies=self.work_item.dependencies,
            fact_digest=self.work_item.fact_digest,
        )

    def create_run(self, **values: object) -> EmployeeRun:
        self._record("create_run", values)
        return self.run

    def get_run(self, run_id: UUID, principal: object) -> EmployeeRun:
        assert principal is self.principal
        assert run_id == self.run.id
        return self.run

    def get_work_item(self, work_item_id: UUID, principal: object) -> WorkItemRecord:
        assert principal is self.principal
        assert work_item_id == self.work_item.id
        return self.work_item

    def get_work_item_impact(
        self, work_item_id: UUID, principal: object
    ) -> WorkItemImpactReport:
        assert principal is self.principal
        assert work_item_id == self.work_item.id
        return self.impact_report

    def retire_work_item(self, **values: object) -> WorkItemRecord:
        self._record("retire_work_item", values)
        if self.retire_error_code is not None:
            error_type = type(
                "TypedWorkItemRetireError",
                (RuntimeContractError,),
                {"code": self.retire_error_code},
            )
            raise error_type(self.retire_error_code)
        action = values["action"]
        result_state = {
            "cancel": "CANCELLED",
            "close": "CLOSED",
            "archive": "ARCHIVED",
        }[action]
        return WorkItemRecord(
            id=self.work_item.id,
            tenant_id=self.work_item.tenant_id,
            business_session_id=self.work_item.business_session_id,
            state=result_state,
            state_version=self.work_item.state_version + 1,
            assigned_employee_instance_id=self.work_item.assigned_employee_instance_id,
            scopes=self.work_item.scopes,
            budget=self.work_item.budget,
            deadline=self.work_item.deadline,
            priority=self.work_item.priority,
            dependencies=self.work_item.dependencies,
            fact_digest="r" * 64,
        )

    def get_runtime_command(
        self, run_id: UUID, idempotency_key: str, principal: object
    ) -> dict[str, object]:
        assert principal is self.principal
        assert run_id == self.run.id
        assert idempotency_key == "pause-1"
        return {
            "id": str(uuid4()),
            "tenant_id": str(TENANT),
            "run_id": str(self.run.id),
            "kind": "pause",
            "expected_state_version": 0,
            "result_state_version": 1,
            "result_state": "WAITING",
            "lease_epoch": 1,
            "command_digest": "c" * 64,
            "idempotency_key": idempotency_key,
            "executor_human_id": str(HUMAN),
            "executor_employee_id": str(EMPLOYEE),
            "created_at": NOW.isoformat(),
        }

    def get_lease(self, run_id: UUID, principal: object) -> LeaseToken:
        assert principal is self.principal
        assert run_id == self.run.id
        return self.lease

    def list_leases(self, run_id: UUID, principal: object) -> tuple[LeaseToken, ...]:
        assert principal is self.principal
        assert run_id == self.run.id
        return (self.lease,)

    def get_checkpoint(
        self, run_id: UUID, sequence: int, principal: object
    ) -> RunCheckpoint:
        assert principal is self.principal
        assert run_id == self.run.id
        assert sequence == 1
        return self.checkpoint

    def list_checkpoints(
        self, run_id: UUID, principal: object
    ) -> tuple[RunCheckpoint, ...]:
        assert principal is self.principal
        assert run_id == self.run.id
        return (self.checkpoint,)

    def get_subrun(
        self, run_id: UUID, subrun_id: UUID, principal: object
    ) -> SubRun:
        assert principal is self.principal
        assert run_id == self.run.id
        assert subrun_id == self.subrun.id
        return self.subrun

    def list_subruns(
        self, run_id: UUID, principal: object
    ) -> tuple[SubRun, ...]:
        assert principal is self.principal
        assert run_id == self.run.id
        return (self.subrun,)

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


def test_work_item_create_exposes_priority_and_dependencies_without_subject_fields() -> None:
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
            "priority": "URGENT",
            "dependency_ids": [str(WORK_ITEM)],
        },
        headers={"If-Match": "*", "Idempotency-Key": "work-create-1"},
    )
    assert response.status_code == 201
    assert response.json()["id"] == str(WORK_ITEM)
    assert runtime.calls[0][1]["business_session_id"] == SESSION
    assert runtime.calls[0][1]["priority"] == "URGENT"
    assert runtime.calls[0][1]["dependency_ids"] == (WORK_ITEM,)
    assert "tenant_id" not in response.request.content.decode()
    assert "human_id" not in response.request.content.decode()
    assert "employee_id" not in response.request.content.decode()


def test_work_item_create_requires_create_precondition_header() -> None:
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
    assert response.status_code == 412
    assert response.json()["code"] == "EXPECTED_VERSION_REQUIRED"
    assert runtime.calls == []


def test_work_item_create_openapi_declares_the_typed_work_item_read_response() -> None:
    client, _runtime = _app()

    operation = client.app.openapi()["paths"]["/api/v1/runtime/work-items"]["post"]

    assert {parameter["name"] for parameter in operation["parameters"]} == {
        "If-Match",
        "Idempotency-Key",
    }
    assert operation["responses"]["201"]["content"]["application/json"]["schema"] == {
        "$ref": "#/components/schemas/WorkItemRead"
    }


def test_work_item_read_returns_only_persisted_ledger_fields() -> None:
    """Removing the read route or adding invented fields must break this API contract."""

    client, runtime = _app()

    response = client.get(f"/api/v1/runtime/work-items/{runtime.work_item.id}")

    assert response.status_code == 200
    payload = response.json()
    assert payload == {
        "id": str(WORK_ITEM),
        "tenant_id": str(TENANT),
        "business_session_id": str(SESSION),
        "state": "OPEN",
        "state_version": 3,
        "assigned_employee_instance_id": str(EMPLOYEE_INSTANCE),
        "scopes": ["orders.read"],
        "budget": "10",
        "deadline": (NOW + timedelta(minutes=5)).isoformat().replace("+00:00", "Z"),
        "priority": "HIGH",
        "dependencies": [
            {
                "id": "10000000-0000-0000-0000-000000000010",
                "tenant_id": str(TENANT),
                "business_session_id": str(SESSION),
                "work_item_id": str(WORK_ITEM),
                "depends_on_work_item_id": "10000000-0000-0000-0000-000000000011",
                "state": "CLOSED",
                "satisfied": True,
                "fact_digest": "e" * 64,
            }
        ],
    }

    paths = client.app.openapi()["paths"]
    assert paths["/api/v1/runtime/work-items/{work_item_id}"]["get"][
        "operationId"
    ] == "getWorkItem"


def test_work_item_impact_report_is_typed_and_reauthorized() -> None:
    client, runtime = _app()

    response = client.get(
        f"/api/v1/runtime/work-items/{runtime.work_item.id}/impact"
    )

    assert response.status_code == 200
    assert response.json() == {
        "work_item_id": str(WORK_ITEM),
        "tenant_id": str(TENANT),
        "business_session_id": str(SESSION),
        "state": "OPEN",
        "state_version": 3,
        "fact_digest": "f" * 64,
        "active_run_count": 0,
        "dependency_digests": ["e" * 64],
        "reverse_dependency_digests": [],
        "blockers": [],
        "retention_implications": ["WORK_ITEM_FACT_RETAINED"],
        "recovery_implications": ["REPLAY_FROM_LIFECYCLE_COMMAND_LEDGER"],
        "impact_report_digest": "a" * 64,
    }
    assert response.json().keys() == {
        "work_item_id",
        "tenant_id",
        "business_session_id",
        "state",
        "state_version",
        "fact_digest",
        "active_run_count",
        "dependency_digests",
        "reverse_dependency_digests",
        "blockers",
        "retention_implications",
        "recovery_implications",
        "impact_report_digest",
    }
    impact_operation = client.app.openapi()["paths"][
        "/api/v1/runtime/work-items/{work_item_id}/impact"
    ]["get"]
    assert impact_operation["operationId"] == "getWorkItemImpactReport"


@pytest.mark.parametrize(
    ("action", "result_state"),
    [("cancel", "CANCELLED"), ("close", "CLOSED"), ("archive", "ARCHIVED")],
)
def test_work_item_retire_commands_require_exact_headers_and_digest_only_body(
    action: str, result_state: str
) -> None:
    client, runtime = _app()
    report_digest = runtime.impact_report.impact_report_digest

    response = client.post(
        f"/api/v1/runtime/work-items/{WORK_ITEM}:{action}",
        json={"impact_report_digest": report_digest},
        headers={"If-Match": '"3"', "Idempotency-Key": f"retire-{action}-1"},
    )

    assert response.status_code == 200
    assert response.json()["state"] == result_state
    assert response.json()["state_version"] == 4
    call = runtime.calls[0]
    assert call[0] == "retire_work_item"
    assert call[1] == {
        "action": action,
        "work_item_id": WORK_ITEM,
        "expected_state_version": 3,
        "impact_report_digest": report_digest,
        "idempotency_key": f"retire-{action}-1",
        "principal": runtime.principal,
    }
    operation = client.app.openapi()[
        "paths"
    ][f"/api/v1/runtime/work-items/{{work_item_id}}:{action}"]["post"]
    assert operation["responses"]["200"]["content"]["application/json"]["schema"] == {
        "$ref": "#/components/schemas/WorkItemRead"
    }
    assert "state" not in response.request.content.decode()
    assert "idempotency_key" not in response.request.content.decode()


def test_work_item_retire_command_rejects_state_in_digest_only_body() -> None:
    client, runtime = _app()

    response = client.post(
        f"/api/v1/runtime/work-items/{WORK_ITEM}:cancel",
        json={
            "impact_report_digest": runtime.impact_report.impact_report_digest,
            "state": "CANCELLED",
        },
        headers={"If-Match": '"3"', "Idempotency-Key": "retire-cancel-unknown"},
    )

    assert response.status_code == 422
    assert runtime.calls == []


@pytest.mark.parametrize(
    "error_code",
    [
        "WORK_ITEM_IMPACT_REPORT_STALE",
        "WORK_ITEM_ACTIVE_RUN",
        "WORK_ITEM_DEPENDENCY_UNMET",
        "WORK_ITEM_STATE_INVALID",
        "STATE_VERSION_CONFLICT",
    ],
)
def test_work_item_retire_command_returns_typed_conflict_error(error_code: str) -> None:
    client, runtime = _app()
    runtime.retire_error_code = error_code

    response = client.post(
        f"/api/v1/runtime/work-items/{WORK_ITEM}:close",
        json={"impact_report_digest": runtime.impact_report.impact_report_digest},
        headers={"If-Match": '"3"', "Idempotency-Key": "retire-close-error"},
    )

    assert response.status_code == 409
    assert response.json() == {"code": error_code, "message": error_code}


@pytest.mark.parametrize(
    ("headers", "code"),
    [
        ({"Idempotency-Key": "retire-header-1"}, "EXPECTED_VERSION_REQUIRED"),
        ({"If-Match": '"3"'}, "IDEMPOTENCY_KEY_REQUIRED"),
    ],
)
def test_work_item_retire_command_requires_if_match_and_idempotency_headers(
    headers: dict[str, str], code: str
) -> None:
    client, runtime = _app()
    response = client.post(
        f"/api/v1/runtime/work-items/{WORK_ITEM}:cancel",
        json={"impact_report_digest": runtime.impact_report.impact_report_digest},
        headers=headers,
    )

    assert response.status_code == 412
    assert response.json()["code"] == code
    assert runtime.calls == []


def test_work_item_priority_update_requires_cas_and_idempotency_headers() -> None:
    client, runtime = _app()
    response = client.patch(
        f"/api/v1/runtime/work-items/{WORK_ITEM}",
        json={"priority": "LOW"},
        headers={"If-Match": '"3"', "Idempotency-Key": "work-update-1"},
    )
    assert response.status_code == 200
    assert response.json()["priority"] == "LOW"
    assert runtime.calls[0][0] == "update_work_item"
    assert runtime.calls[0][1]["expected_state_version"] == 3
    assert runtime.calls[0][1]["idempotency_key"] == "work-update-1"


def test_work_item_draft_update_accepts_editable_fields_and_preserves_tri_state() -> None:
    client, runtime = _app()
    assignee = uuid4()
    response = client.patch(
        f"/api/v1/runtime/work-items/{WORK_ITEM}",
        json={
            "scopes": ["orders.read", "orders.write"],
            "budget": "12.50",
            "assigned_employee_instance_id": str(assignee),
            "deadline": "2026-09-09T12:00:00Z",
            "priority": "URGENT",
        },
        headers={"If-Match": '"3"', "Idempotency-Key": "work-update-draft-1"},
    )
    assert response.status_code == 200
    assert runtime.calls[0][1]["scopes"] == frozenset({"orders.read", "orders.write"})
    assert runtime.calls[0][1]["budget"] == 12.5
    assert runtime.calls[0][1]["assigned_employee_instance_id"] == assignee
    assert runtime.calls[0][1]["deadline"].isoformat() == "2026-09-09T12:00:00+00:00"
    assert runtime.calls[0][1]["priority"] == "URGENT"
    assert response.json()["assigned_employee_instance_id"] == str(assignee)
    assert set(response.json()["scopes"]) == {"orders.read", "orders.write"}
    assert response.json()["budget"] == "12.50"
    assert response.json()["deadline"] == "2026-09-09T12:00:00Z"


def test_work_item_draft_update_rejects_empty_patch() -> None:
    client, runtime = _app()
    response = client.patch(
        f"/api/v1/runtime/work-items/{WORK_ITEM}",
        json={},
        headers={"If-Match": '"3"', "Idempotency-Key": "work-update-draft-empty"},
    )
    assert response.status_code == 422
    assert "at least one editable workitem field" in response.text.lower()
    assert runtime.calls == []


def test_work_item_draft_update_preserves_omitted_fields() -> None:
    client, runtime = _app()
    response = client.patch(
        f"/api/v1/runtime/work-items/{WORK_ITEM}",
        json={"budget": "12.50"},
        headers={"If-Match": '"3"', "Idempotency-Key": "work-update-budget-1"},
    )

    assert response.status_code == 200
    assert response.json()["budget"] == "12.50"
    assert response.json()["assigned_employee_instance_id"] == str(EMPLOYEE_INSTANCE)
    assert response.json()["priority"] == "HIGH"
    command = runtime.calls[0][1]
    assert "assigned_employee_instance_id" not in command
    assert "scopes" not in command
    assert "deadline" not in command
    assert "priority" not in command


def test_work_item_draft_update_explicit_null_unassigns() -> None:
    client, runtime = _app()
    response = client.patch(
        f"/api/v1/runtime/work-items/{WORK_ITEM}",
        json={"assigned_employee_instance_id": None},
        headers={"If-Match": '"3"', "Idempotency-Key": "work-unassign-1"},
    )

    assert response.status_code == 200
    assert response.json()["assigned_employee_instance_id"] is None
    assert runtime.calls[0][1]["assigned_employee_instance_id"] is None


@pytest.mark.parametrize("field", ["priority", "budget"])
def test_work_item_draft_update_rejects_explicit_null_for_non_nullable_fields(
    field: str,
) -> None:
    client, runtime = _app()
    response = client.patch(
        f"/api/v1/runtime/work-items/{WORK_ITEM}",
        json={field: None},
        headers={"If-Match": '"3"', "Idempotency-Key": f"work-null-{field}"},
    )

    assert response.status_code == 422
    assert response.json()["code"] == "INVALID_WORK_ITEM_UPDATE"
    assert runtime.calls == []


def test_work_item_draft_update_rejects_unknown_fields() -> None:
    client, runtime = _app()
    response = client.patch(
        f"/api/v1/runtime/work-items/{WORK_ITEM}",
        json={"work_item_key": "forged"},
        headers={"If-Match": '"3"', "Idempotency-Key": "work-update-unknown-1"},
    )

    assert response.status_code == 422
    assert runtime.calls == []


def test_work_item_draft_update_preserves_explicit_null_assignment() -> None:
    client, runtime = _app()
    response = client.patch(
        f"/api/v1/runtime/work-items/{WORK_ITEM}",
        json={"assigned_employee_instance_id": None},
        headers={"If-Match": '"3"', "Idempotency-Key": "work-update-unassign"},
    )
    assert response.status_code == 200
    assert "assigned_employee_instance_id" in runtime.calls[0][1]
    assert runtime.calls[0][1]["assigned_employee_instance_id"] is None


def test_work_item_priority_update_rejects_dependency_replacement_with_typed_error() -> None:
    client, runtime = _app()
    response = client.patch(
        f"/api/v1/runtime/work-items/{WORK_ITEM}",
        json={"priority": "LOW", "dependency_ids": [str(uuid4())]},
        headers={"If-Match": "3", "Idempotency-Key": "work-update-2"},
    )
    assert response.status_code == 409
    assert response.json()["code"] == "WORK_ITEM_DEPENDENCIES_IMMUTABLE"
    assert runtime.calls == []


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


def test_runtime_command_read_reauthorizes_and_returns_executor_and_status() -> None:
    client, runtime = _app()

    response = client.get(
        f"/api/v1/runtime/runs/{runtime.run.id}/commands/pause-1"
    )

    assert response.status_code == 200
    payload = response.json()
    assert payload["run_id"] == str(runtime.run.id)
    assert payload["idempotency_key"] == "pause-1"
    assert payload["result_state"] == "WAITING"
    assert payload["executor_human_id"] == str(HUMAN)
    assert payload["executor_employee_id"] == str(EMPLOYEE)


def test_runtime_command_read_requires_verified_principal() -> None:
    app = create_app(projection_source=ProjectionSource(), runtime_service=object())

    response = TestClient(app).get(
        f"/api/v1/runtime/runs/{uuid4()}/commands/pause-1"
    )

    assert response.status_code == 401
    assert response.json()["code"] == "AUTH_CONTEXT_REQUIRED"


def test_runtime_service_forwards_dlq_read_through_bound_principal() -> None:
    actor = _principal()
    repository = object.__new__(RuntimeRepository)
    calls: list[tuple[object, int]] = []

    def read_dlq(*, principal: object, limit: int) -> tuple[str, ...]:
        calls.append((principal, limit))
        return ("redacted-entry",)

    repository.list_dead_letter_queue = read_dlq  # type: ignore[method-assign]
    service = RuntimeService(repository, principal=actor)

    assert service.list_dead_letter_queue(principal=actor, limit=7) == (
        "redacted-entry",
    )
    assert calls == [(actor, 7)]


def test_runtime_service_forwards_work_item_read_through_bound_principal() -> None:
    """Only the exact sealed actor or its matching contract may read a WorkItem."""

    actor = _principal()
    repository = object.__new__(RuntimeRepository)
    calls: list[tuple[UUID, object]] = []

    def read_work_item(work_item_id: UUID, principal: object) -> WorkItemRecord:
        calls.append((work_item_id, principal))
        return WorkItemRecord(
            id=work_item_id,
            tenant_id=TENANT,
            business_session_id=SESSION,
            state="OPEN",
            state_version=0,
            assigned_employee_instance_id=None,
            scopes=frozenset({"orders.read"}),
            budget=Decimal(1),
            deadline=NOW,
        )

    repository.get_work_item = read_work_item  # type: ignore[method-assign]
    service = RuntimeService(repository, principal=actor)

    assert service.get_work_item(WORK_ITEM, actor).id == WORK_ITEM
    assert service.get_work_item(WORK_ITEM, actor.as_contract()).id == WORK_ITEM
    with pytest.raises(RuntimeRepositoryAuthorityError):
        service.get_work_item(WORK_ITEM, _principal())
    assert calls == [(WORK_ITEM, actor), (WORK_ITEM, actor)]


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
    assert paths["/api/v1/runtime/work-items/{work_item_id}"]["patch"][
        "operationId"
    ] == "updateWorkItem"
    assert paths["/api/v1/runtime/runs"]["post"]["operationId"] == (
        "createEmployeeRun"
    )
    assert paths["/api/v1/runtime/runs/{run_id}"]["get"]["operationId"] == (
        "getEmployeeRun"
    )
    assert paths["/api/v1/runtime/runs/{run_id}/commands/{idempotency_key}"]["get"][
        "operationId"
    ] == "getRuntimeCommand"


def test_execution_lease_read_routes_delegate_tenant_bound_authority() -> None:
    client, runtime = _app()

    current = client.get(f"/api/v1/runtime/runs/{runtime.run.id}/lease")
    assert current.status_code == 200
    assert current.json()["lease_id"] == str(runtime.lease.lease_id)

    history = client.get(f"/api/v1/runtime/runs/{runtime.run.id}/leases")
    assert history.status_code == 200
    assert history.json() == [current.json()]

    paths = client.app.openapi()["paths"]
    assert paths["/api/v1/runtime/runs/{run_id}/lease"]["get"]["operationId"] == (
        "getExecutionLease"
    )
    assert paths["/api/v1/runtime/runs/{run_id}/leases"]["get"]["operationId"] == (
        "listExecutionLeaseHistory"
    )


def test_checkpoint_read_routes_return_immutable_references_only() -> None:
    """Checkpoint readers must expose typed references, never state bytes."""

    client, runtime = _app()

    single = client.get(
        f"/api/v1/runtime/runs/{runtime.run.id}/checkpoints/1"
    )
    assert single.status_code == 200
    assert single.json() == runtime.checkpoint.model_dump(mode="json")
    assert "state_bytes" not in single.json()

    collection = client.get(f"/api/v1/runtime/runs/{runtime.run.id}/checkpoints")
    assert collection.status_code == 200
    assert collection.json() == [single.json()]

    paths = client.app.openapi()["paths"]
    assert paths["/api/v1/runtime/runs/{run_id}/checkpoints/{sequence}"]["get"][
        "operationId"
    ] == "getRunCheckpoint"
    assert paths["/api/v1/runtime/runs/{run_id}/checkpoints"]["get"][
        "operationId"
    ] == "listRunCheckpoints"


def test_subrun_read_routes_return_only_immutable_delegation_facts() -> None:
    """SubRun readers expose only the existing immutable delegation contract."""

    client, runtime = _app()

    single = client.get(
        f"/api/v1/runtime/runs/{runtime.run.id}/subruns/{runtime.subrun.id}"
    )
    assert single.status_code == 200
    assert single.json() == runtime.subrun.model_dump(mode="json")
    assert set(single.json()) == set(type(runtime.subrun).model_fields)
    assert "status" not in single.json()
    assert "state_bytes" not in single.json()

    collection = client.get(f"/api/v1/runtime/runs/{runtime.run.id}/subruns")
    assert collection.status_code == 200
    assert collection.json() == [single.json()]

    paths = client.app.openapi()["paths"]
    assert paths["/api/v1/runtime/runs/{run_id}/subruns/{subrun_id}"]["get"][
        "operationId"
    ] == "getRunSubRun"
    assert paths["/api/v1/runtime/runs/{run_id}/subruns"]["get"][
        "operationId"
    ] == "listRunSubRuns"
