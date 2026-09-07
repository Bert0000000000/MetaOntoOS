"""TDD service boundary tests for WorkItem priority/dependency lifecycle."""

from __future__ import annotations

from datetime import UTC, datetime, timedelta
from decimal import Decimal
from uuid import UUID, uuid4

import pytest
from conftest import verified_principal
from mate_kernel.runtime.contracts import RuntimeContractError, StateVersionConflict
from mate_tech_orchestrator.repositories.sql_models import WorkItemRecord
from mate_tech_orchestrator.repositories.sql_store import (
    RuntimeRepositoryAuthorityError,
    ValidatedRuntimeAuthenticationContext,
    VerifiedRuntimePrincipal,
)
from mate_tech_orchestrator.runtime.repository import RuntimeRepository
from mate_tech_orchestrator.runtime.service import RuntimeService
from sqlalchemy import Engine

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


def test_runtime_service_forwards_full_draft_update_contract() -> None:
    actor = _principal()
    repository = object.__new__(RuntimeRepository)
    calls: list[dict[str, object]] = []
    assignee = uuid4()

    def update_work_item(**values: object) -> WorkItemRecord:
        calls.append(values)
        return _record(priority=str(values["priority"]))

    repository.update_work_item = update_work_item  # type: ignore[method-assign]
    service = RuntimeService(repository, principal=actor)

    result = service.update_work_item(
        work_item_id=ITEM,
        expected_state_version=0,
        scopes=frozenset({"orders.read", "orders.write"}),
        budget=Decimal("12.50"),
        assigned_employee_instance_id=assignee,
        deadline=NOW,
        priority="URGENT",
        idempotency_key="work-update-full-1",
        principal=actor,
    )

    assert result.priority == "URGENT"
    assert calls[0]["scopes"] == frozenset({"orders.read", "orders.write"})
    assert calls[0]["budget"] == Decimal("12.50")
    assert calls[0]["assigned_employee_instance_id"] == assignee
    assert calls[0]["deadline"] == NOW


@pytest.mark.parametrize(
    ("patch", "message"),
    [
        ({"scopes": frozenset()}, "scope"),
        ({"budget": Decimal(0)}, "budget"),
        ({"budget": None}, "budget"),
        ({"priority": None}, "priority"),
        ({"deadline": datetime(2026, 9, 8)}, "timezone"),  # noqa: DTZ001
        ({"deadline": datetime.now(UTC) - timedelta(seconds=1)}, "future"),
    ],
)
def test_repository_rejects_invalid_draft_fields_before_database_access(
    patch: dict[str, object], message: str
) -> None:
    """Validation must not depend on reaching PostgreSQL."""

    repository = object.__new__(RuntimeRepository)

    with pytest.raises(ValueError, match=message):
        repository.update_work_item(
            work_item_id=ITEM,
            expected_state_version=0,
            idempotency_key="invalid-work-update-1",
            principal=_principal(),
            **patch,
        )


def test_repository_rejects_update_after_a_run_exists(
    live_engine: Engine, seeded_authority: dict[str, object]
) -> None:
    """OPEN is not editable after execution has fixed the WorkItem inputs."""

    item = seeded_authority["item"]
    with live_engine.begin() as connection:
        principal = verified_principal(connection)
        repository = RuntimeRepository(connection)
        with pytest.raises(RuntimeContractError, match="[Rr]un"):
            repository.update_work_item(
                work_item_id=item.id,
                expected_state_version=item.state_version,
                priority="LOW",
                idempotency_key=f"run-started-update-{uuid4().hex}",
                principal=principal,
            )


def test_repository_combined_patch_replays_and_preserves_stale_cas(
    live_engine: Engine, seeded_authority: dict[str, object]
) -> None:
    """The complete PATCH command, not only priority, owns replay identity."""

    session = seeded_authority["session"]
    instance = seeded_authority["instance"]
    deadline = datetime.now(UTC) + timedelta(hours=1)
    idempotency_key = f"combined-work-update-{uuid4().hex}"
    with live_engine.begin() as connection:
        principal = verified_principal(connection)
        repository = RuntimeRepository(connection)
        item = repository.create_work_item(
            business_session_id=session.id,
            work_item_key=f"combined-update-{uuid4().hex}",
            scopes=frozenset({"orders.read"}),
            budget=Decimal(10),
            deadline=deadline + timedelta(hours=1),
            idempotency_key=f"combined-create-{uuid4().hex}",
            principal=principal,
        )
        command = {
            "work_item_id": item.id,
            "expected_state_version": item.state_version,
            "scopes": frozenset({"orders.read", "orders.write"}),
            "budget": Decimal("12.50"),
            "assigned_employee_instance_id": instance.id,
            "deadline": deadline,
            "priority": "URGENT",
            "idempotency_key": idempotency_key,
            "principal": principal,
        }

        first = repository.update_work_item(**command)
        replay = repository.update_work_item(**command)

        assert replay == first
        assert first.state_version == item.state_version + 1
        assert first.scopes == frozenset({"orders.read", "orders.write"})
        assert first.budget == Decimal("12.50")
        assert first.assigned_employee_instance_id == instance.id
        assert first.deadline == deadline
        assert first.priority == "URGENT"
        with pytest.raises(StateVersionConflict):
            repository.update_work_item(
                work_item_id=item.id,
                expected_state_version=item.state_version,
                priority="LOW",
                idempotency_key=f"stale-work-update-{uuid4().hex}",
                principal=principal,
            )


def test_repository_rejects_assignee_without_current_authority(
    live_engine: Engine, seeded_authority: dict[str, object]
) -> None:
    session = seeded_authority["session"]
    with live_engine.begin() as connection:
        principal = verified_principal(connection)
        repository = RuntimeRepository(connection)
        item = repository.create_work_item(
            business_session_id=session.id,
            work_item_key=f"invalid-assignee-{uuid4().hex}",
            scopes=frozenset({"orders.read"}),
            budget=Decimal(10),
            deadline=datetime.now(UTC) + timedelta(hours=1),
            idempotency_key=f"invalid-assignee-create-{uuid4().hex}",
            principal=principal,
        )

        with pytest.raises(RuntimeRepositoryAuthorityError, match="assign"):
            repository.update_work_item(
                work_item_id=item.id,
                expected_state_version=item.state_version,
                assigned_employee_instance_id=uuid4(),
                idempotency_key=f"invalid-assignee-update-{uuid4().hex}",
                principal=principal,
            )
