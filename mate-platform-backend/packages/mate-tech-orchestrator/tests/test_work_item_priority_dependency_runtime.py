"""TDD service boundary tests for WorkItem priority/dependency lifecycle."""

from __future__ import annotations

from datetime import UTC, datetime
from decimal import Decimal
from uuid import UUID, uuid4

import pytest
from mate_tech_orchestrator.repositories.sql_models import WorkItemRecord
from mate_tech_orchestrator.repositories.sql_store import (
    RuntimeRepositoryAuthorityError,
    ValidatedRuntimeAuthenticationContext,
    VerifiedRuntimePrincipal,
)
from mate_tech_orchestrator.runtime.repository import RuntimeRepository
from mate_tech_orchestrator.runtime.service import RuntimeService

TENANT = UUID("aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa")
SESSION = UUID("bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb")
ITEM = UUID("cccccccc-cccc-cccc-cccc-cccccccccccc")
NOW = datetime(2026, 9, 8, tzinfo=UTC)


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
                    "human_id": uuid4(),
                    "employee_id": uuid4(),
                    "correlation_id": uuid4(),
                    "authorization_digest": "a" * 64,
                    "policy_watermark": "policy-1",
                    "relationship_watermark": "relationship-1",
                    "revocation_watermark": "revocation-1",
                },
            )()
        )
    )


def _record(*, priority: str = "NORMAL") -> WorkItemRecord:
    return WorkItemRecord(
        id=ITEM,
        tenant_id=TENANT,
        business_session_id=SESSION,
        state="OPEN",
        state_version=0,
        assigned_employee_instance_id=None,
        scopes=frozenset({"orders.read"}),
        budget=Decimal(1),
        deadline=NOW,
        priority=priority,
    )


def test_runtime_service_forwards_priority_and_dependencies_to_bound_repository() -> None:
    actor = _principal()
    repository = object.__new__(RuntimeRepository)
    calls: list[dict[str, object]] = []
    dependency_id = uuid4()

    def create_work_item(**values: object) -> WorkItemRecord:
        calls.append(values)
        return _record(priority=str(values["priority"]))

    repository.create_work_item = create_work_item  # type: ignore[method-assign]
    service = RuntimeService(repository, principal=actor)

    result = service.create_work_item(
        business_session_id=SESSION,
        work_item_key="work-1",
        scopes=frozenset({"orders.read"}),
        budget=1,
        deadline=NOW,
        idempotency_key="work-create-1",
        priority="HIGH",
        dependency_ids=(dependency_id,),
        principal=actor,
    )

    assert result.priority == "HIGH"
    assert calls[0]["priority"] == "HIGH"
    assert calls[0]["dependency_ids"] == (dependency_id,)
    assert calls[0]["principal"] is actor


def test_runtime_service_updates_priority_with_bound_verified_principal() -> None:
    actor = _principal()
    repository = object.__new__(RuntimeRepository)
    calls: list[dict[str, object]] = []

    def update_work_item(**values: object) -> WorkItemRecord:
        calls.append(values)
        return _record(priority=str(values["priority"]))

    repository.update_work_item = update_work_item  # type: ignore[method-assign]
    service = RuntimeService(repository, principal=actor)

    result = service.update_work_item(
        work_item_id=ITEM,
        expected_state_version=0,
        priority="URGENT",
        idempotency_key="work-update-1",
        principal=actor,
    )

    assert result.priority == "URGENT"
    assert calls[0]["principal"] is actor
    with pytest.raises(RuntimeRepositoryAuthorityError):
        service.update_work_item(
            work_item_id=ITEM,
            expected_state_version=0,
            priority="LOW",
            idempotency_key="work-update-2",
            principal=_principal(),
        )
