"""RED contract tests for the Runtime WorkItem retire lifecycle.

These tests intentionally describe the repository/service seam before the
implementation of ``REQ-M02-WORKITEM-RETIRE``.  They do not add a second
WorkItem authority or a test-only lifecycle implementation.
"""

from __future__ import annotations

import inspect
from datetime import UTC, datetime
from decimal import Decimal
from uuid import UUID, uuid4

import pytest
from mate_kernel.runtime.contracts import RuntimeContractError
from mate_tech_orchestrator.repositories.sql_models import WorkItemRecord
from mate_tech_orchestrator.repositories.sql_store import (
    RuntimeRepositoryAuthorityError,
    ValidatedRuntimeAuthenticationContext,
    VerifiedRuntimePrincipal,
)
from mate_tech_orchestrator.runtime.repository import (
    RuntimeIdempotencyConflict,
    RuntimeRepository,
    WorkItemLifecycleConflict,
)
from mate_tech_orchestrator.runtime.service import RuntimeService

TENANT = UUID("aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa")
SESSION = UUID("bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb")
ITEM = UUID("cccccccc-cccc-cccc-cccc-cccccccccccc")
NOW = datetime(2026, 9, 8, tzinfo=UTC)
IMPACT_DIGEST = "d" * 64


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


def _record(
    *, state: str = "OPEN", state_version: int = 0, fact_digest: str | None = None
) -> WorkItemRecord:
    return WorkItemRecord(
        id=ITEM,
        tenant_id=TENANT,
        business_session_id=SESSION,
        state=state,
        state_version=state_version,
        assigned_employee_instance_id=None,
        scopes=frozenset({"orders.read"}),
        budget=Decimal(1),
        deadline=NOW,
        fact_digest=fact_digest,
    )


def test_runtime_service_forwards_impact_report_request_to_bound_repository() -> None:
    actor = _principal()
    repository = object.__new__(RuntimeRepository)
    calls: list[tuple[UUID, object]] = []
    report = {"work_item_id": ITEM, "impact_report_digest": IMPACT_DIGEST}

    def get_work_item_impact(work_item_id: UUID, principal: object) -> object:
        calls.append((work_item_id, principal))
        return report

    repository.get_work_item_impact = get_work_item_impact  # type: ignore[method-assign]
    service = RuntimeService(repository, principal=actor)

    assert service.get_work_item_impact(ITEM, principal=actor) is report
    assert calls == [(ITEM, actor)]


@pytest.mark.parametrize(
    ("action", "result_state"),
    [("cancel", "CANCELLED"), ("close", "CLOSED"), ("archive", "ARCHIVED")],
)
def test_runtime_service_forwards_retire_cas_impact_and_idempotency_contract(
    action: str, result_state: str
) -> None:
    actor = _principal()
    repository = object.__new__(RuntimeRepository)
    calls: list[dict[str, object]] = []

    def retire_work_item(**values: object) -> WorkItemRecord:
        calls.append(values)
        return _record(state=result_state, state_version=4)

    repository.retire_work_item = retire_work_item  # type: ignore[method-assign]
    service = RuntimeService(repository, principal=actor)

    result = service.retire_work_item(
        action=action,
        work_item_id=ITEM,
        expected_state_version=3,
        impact_report_digest=IMPACT_DIGEST,
        idempotency_key=f"retire-{action}",
        principal=actor,
    )

    assert result.state == result_state
    assert calls == [
        {
            "action": action,
            "work_item_id": ITEM,
            "expected_state_version": 3,
            "impact_report_digest": IMPACT_DIGEST,
            "idempotency_key": f"retire-{action}",
            "principal": actor,
        }
    ]


def test_work_item_lifecycle_conflict_preserves_stable_error_code() -> None:
    error = WorkItemLifecycleConflict("WORK_ITEM_ACTIVE_RUN")

    assert isinstance(error, RuntimeContractError)
    assert error.code == "WORK_ITEM_ACTIVE_RUN"
    assert str(error) == "WORK_ITEM_ACTIVE_RUN"


def test_runtime_service_rejects_foreign_dual_subject_for_impact_and_retire() -> None:
    actor = _principal()
    foreign = _principal()
    repository = object.__new__(RuntimeRepository)
    repository.get_work_item_impact = lambda *_args, **_kwargs: object()  # type: ignore[method-assign]
    repository.retire_work_item = lambda **_kwargs: _record(  # type: ignore[method-assign]
        state="CANCELLED", state_version=1
    )
    service = RuntimeService(repository, principal=actor)

    with pytest.raises(RuntimeRepositoryAuthorityError):
        service.get_work_item_impact(ITEM, principal=foreign)
    with pytest.raises(RuntimeRepositoryAuthorityError):
        service.retire_work_item(
            action="cancel",
            work_item_id=ITEM,
            expected_state_version=0,
            impact_report_digest=IMPACT_DIGEST,
            idempotency_key="foreign-retire",
            principal=foreign,
        )


def test_runtime_service_preserves_active_run_and_dependency_fences() -> None:
    actor = _principal()
    repository = object.__new__(RuntimeRepository)

    def retire_work_item(**_values: object) -> WorkItemRecord:
        raise RuntimeContractError("WORK_ITEM_ACTIVE_RUN")

    repository.retire_work_item = retire_work_item  # type: ignore[method-assign]
    service = RuntimeService(repository, principal=actor)

    with pytest.raises(RuntimeContractError, match="WORK_ITEM_ACTIVE_RUN"):
        service.retire_work_item(
            action="cancel",
            work_item_id=ITEM,
            expected_state_version=0,
            impact_report_digest=IMPACT_DIGEST,
            idempotency_key="active-run",
            principal=actor,
        )

    def create_run(**_values: object) -> object:
        raise RuntimeContractError("WORK_ITEM_DEPENDENCY_UNMET")

    repository.create_run = create_run  # type: ignore[method-assign]
    with pytest.raises(RuntimeContractError, match="WORK_ITEM_DEPENDENCY_UNMET"):
        service.create_run(principal=actor)


def test_runtime_service_preserves_lifecycle_replay_and_content_conflict() -> None:
    actor = _principal()
    repository = object.__new__(RuntimeRepository)
    command: dict[str, object] | None = None
    receipt = _record(
        state="CANCELLED", state_version=1, fact_digest="f" * 64
    )

    def retire_work_item(**values: object) -> WorkItemRecord:
        nonlocal command
        if command is None:
            command = values
            return receipt
        if values == command:
            return receipt
        raise RuntimeIdempotencyConflict("lifecycle command content differs")

    repository.retire_work_item = retire_work_item  # type: ignore[method-assign]
    service = RuntimeService(repository, principal=actor)
    values = {
        "action": "cancel",
        "work_item_id": ITEM,
        "expected_state_version": 0,
        "impact_report_digest": IMPACT_DIGEST,
        "idempotency_key": "replay-cancel",
        "principal": actor,
    }

    first = service.retire_work_item(**values)
    replay = service.retire_work_item(**values)
    assert replay == first
    assert replay.fact_digest == "f" * 64
    with pytest.raises(RuntimeIdempotencyConflict):
        service.retire_work_item(**{**values, "impact_report_digest": "e" * 64})


def test_repository_exposes_the_retire_and_impact_methods_with_cas_inputs() -> None:
    impact = inspect.signature(RuntimeRepository.get_work_item_impact)
    retire = inspect.signature(RuntimeRepository.retire_work_item)

    assert {"work_item_id", "principal"} <= set(impact.parameters)
    assert {
        "action",
        "work_item_id",
        "expected_state_version",
        "impact_report_digest",
        "idempotency_key",
        "principal",
    } <= set(retire.parameters)


def test_repository_retire_sql_contract_is_locked_and_append_only() -> None:
    """The lifecycle command must fence all mutable facts in one transaction."""

    source = inspect.getsource(RuntimeRepository).lower()
    assert "def retire_work_item" in source
    retire_source = source[source.index("def retire_work_item") :]

    # The WorkItem row and command content must be evaluated atomically.
    assert "for update" in retire_source
    assert "for update of item, session, instance, assignment" in retire_source
    assert "work_items" in retire_source
    assert "state_version" in retire_source
    assert "impact_report_digest" in retire_source
    assert "work_item_lifecycle_commands" in retire_source
    assert "idempotency_key" in retire_source

    # A live Run/Lease or stale dual-subject context must fail closed.
    assert "employee_runs" in retire_source
    assert "execution_leases" in retire_source
    for watermark in (
        "human_subject_id",
        "employee_subject_id",
        "policy_watermark",
        "relationship_watermark",
        "revocation_watermark",
    ):
        assert watermark in retire_source

    # The immutable command fact must retain the result fact binding.
    assert "result_fact_digest" in retire_source
    assert "command_digest" in retire_source


def test_repository_create_run_sql_contract_rejects_unsatisfied_dependencies() -> None:
    """Run creation must enforce CLOSED prerequisites, not trust projections."""

    source = inspect.getsource(RuntimeRepository.create_run).lower()
    assert "not exists" in source
    assert "work_item_dependencies" in source
    assert "closed" in source
    assert (
        "state <> 'closed'" in source
        or "state != 'closed'" in source
        or "state not in ('closed')" in source
    )


def test_repository_dependency_projection_fails_closed_and_serializes_prerequisites() -> None:
    """Impact and Run paths must not use an unscoped dependency projection."""

    source = inspect.getsource(RuntimeRepository).lower()
    assert "_load_visible_reverse_dependency_digests" in source
    assert "runtime_assignment_authority_current" in source
    assert "len(rows) != total" in source
    assert "for update of prerequisite" in source


def test_repository_replay_reauthorizes_current_session_and_assignment() -> None:
    """Idempotent replay must not bypass the current authorization fence."""

    source = inspect.getsource(RuntimeRepository.retire_work_item).lower()
    replay_segment = source[source.index("if existing_command is not none") :]
    assert "runtime_assignment_authority_current" in replay_segment
    assert "session.state = 'open'" in replay_segment
    assert "for update of item, session, instance, assignment" in replay_segment
