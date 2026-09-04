from __future__ import annotations

from concurrent.futures import ThreadPoolExecutor
from datetime import timedelta
from uuid import uuid4

import pytest
import sqlalchemy as sa
from conftest import DIGESTS, EMPLOYEE_A, verified_principal
from sqlalchemy import Engine


def _create_plan(
    connection: object,
    seeded_authority: dict[str, object],
    *,
    state: str = "APPROVED",
    expires_delta: timedelta = timedelta(minutes=30),
    approval_digest: str | None = None,
) -> object:
    from mate_kernel.artifact.contracts import ActionPlan, ApprovalRecord
    from mate_tech_orchestrator.employees.assembly import EmployeeAssemblyService
    from mate_tech_orchestrator.runtime.repository import ArtifactCoreRepository

    run = seeded_authority["run"]
    principal = verified_principal(connection)
    if approval_digest is None:
        action_plan = ActionPlan.issue(
            tenant_id=run.tenant_id,
            action_plan_id=uuid4(),
            run_id=run.id,
            action_version_digest="c" * 64,
            parameters={"operation": "assemble-employee"},
            evidence_digest="d" * 64,
            data_snapshot_digest="e" * 64,
            expires_at=seeded_authority["now"] + timedelta(hours=1),
            created_at=seeded_authority["now"],
        )
        artifacts = ArtifactCoreRepository(connection)
        artifacts.put_action_plan(
            action_plan,
            idempotency_key=f"assembly-action-{uuid4().hex}",
            principal=principal,
        )
        approval = ApprovalRecord.issue(
            tenant_id=run.tenant_id,
            approval_id=uuid4(),
            action_plan_digest=action_plan.digest,
            parameter_digest=action_plan.parameter_digest,
            evidence_digest=action_plan.evidence_digest,
            data_snapshot_digest=action_plan.data_snapshot_digest,
            policy_version_digest=run.model_policy_digest,
            approved_by=run.human_id,
            allowed_uses=1,
            expires_at=seeded_authority["now"] + timedelta(hours=1),
            created_at=seeded_authority["now"],
        )
        artifacts.put_approval(
            approval,
            idempotency_key=f"assembly-approval-{uuid4().hex}",
            principal=principal,
        )
        approval_digest = approval.digest
    return EmployeeAssemblyService(connection).create_plan(
        plan_key=f"plan-{uuid4().hex}",
        state=state,
        employee_id=str(EMPLOYEE_A),
        employee_version_id=seeded_authority["version"].id,
        employee_version_digest=run.employee_version_digest,
        capability_catalog_digest=run.capability_catalog_digest,
        knowledge_snapshot_digest=DIGESTS["knowledge"],
        model_policy_digest=run.model_policy_digest,
        memory_policy_digest=run.memory_policy_digest,
        authorization_digest=run.authorization_digest,
        approval_digest=approval_digest,
        human_grants=frozenset({"orders.read", "orders.write", "admin"}),
        employee_capabilities=frozenset(
            {"orders.read", "orders.write", "reports.create"}
        ),
        resource_policy_scopes=frozenset({"orders.read", "reports.create"}),
        plan_scopes=frozenset({"orders.read", "orders.write"}),
        budget=50,
        expires_at=seeded_authority["now"] + expires_delta,
        idempotency_key=f"create-plan-{uuid4().hex}",
        principal=principal,
    )


def test_dynamic_assembly_plan_rejects_an_unpersisted_approval_dependency(
    live_engine: Engine, seeded_authority: dict[str, object]
) -> None:
    with live_engine.begin() as connection, pytest.raises(ValueError, match="approval"):
        _create_plan(
            connection,
            seeded_authority,
            approval_digest=DIGESTS["approval"],
        )


def test_dynamic_assembly_persists_only_four_way_intersection_and_fixed_receipt(
    live_engine: Engine, seeded_authority: dict[str, object]
) -> None:
    from mate_kernel.runtime.contracts import DelegationEscalation
    from mate_tech_orchestrator.employees.assembly import EmployeeAssemblyService

    with live_engine.begin() as connection:
        plan = _create_plan(connection, seeded_authority)

    def attempt(idempotency_key: str) -> tuple[str, object]:
        try:
            with live_engine.begin() as connection:
                principal = verified_principal(connection)
                return (
                    idempotency_key,
                    EmployeeAssemblyService(connection).assemble(
                        plan_id=plan.id,
                        run_id=seeded_authority["run"].id,
                        idempotency_key=idempotency_key,
                        principal=principal,
                    ),
                )
        except DelegationEscalation as error:
            return idempotency_key, error

    keys = [f"assemble-{uuid4().hex}" for _ in range(2)]
    with ThreadPoolExecutor(max_workers=2) as executor:
        results = list(executor.map(attempt, keys))
    successes = [(key, value) for key, value in results if isinstance(value, tuple)]
    denials = [value for _, value in results if isinstance(value, DelegationEscalation)]
    assert len(successes) == 1
    assert len(denials) == 1
    assert "allowed uses" in str(denials[0])
    successful_key, (instance, receipt) = successes[0]

    with live_engine.begin() as connection:
        principal = verified_principal(connection)
        replayed_instance, replayed_receipt = EmployeeAssemblyService(
            connection
        ).assemble(
            plan_id=plan.id,
            run_id=seeded_authority["run"].id,
            idempotency_key=successful_key,
            principal=principal,
        )
        assert (
            connection.execute(
                sa.text(
                    "SELECT has_table_privilege("
                    "'metaplatform_runtime_app', 'approval_records', 'UPDATE')"
                )
            ).scalar_one()
            is False
        )

    assert instance.scopes == frozenset({"orders.read"})
    assert receipt.employee_version_digest == plan.employee_version_digest
    assert receipt.authorization_digest == plan.authorization_digest
    assert instance.expires_at <= seeded_authority["run"].deadline
    assert replayed_instance.id == instance.id
    assert replayed_receipt.id == receipt.id
    assert replayed_receipt.digest == receipt.digest


@pytest.mark.parametrize("state", ["DRAFT", "REVOKED", "EXPIRED"])
def test_dynamic_assembly_rejects_non_approved_plan(
    live_engine: Engine, seeded_authority: dict[str, object], state: str
) -> None:
    from mate_kernel.runtime.contracts import DelegationEscalation
    from mate_tech_orchestrator.employees.assembly import EmployeeAssemblyService

    with live_engine.begin() as connection:
        plan = _create_plan(connection, seeded_authority, state=state)
        principal = verified_principal(connection)
        with pytest.raises(DelegationEscalation):
            EmployeeAssemblyService(connection).assemble(
                plan_id=plan.id,
                run_id=seeded_authority["run"].id,
                idempotency_key=f"rejected-assembly-{uuid4().hex}",
                principal=principal,
            )


def test_expired_ephemeral_instance_is_cleaned_with_append_only_receipt(
    live_engine: Engine, seeded_authority: dict[str, object]
) -> None:
    from mate_tech_orchestrator.employees.assembly import (
        EmployeeAssemblyService,
        EphemeralEmployeeUnavailable,
    )

    with live_engine.begin() as connection:
        plan = _create_plan(
            connection, seeded_authority, expires_delta=timedelta(seconds=30)
        )
        principal = verified_principal(connection)
        service = EmployeeAssemblyService(connection)
        instance, _ = service.assemble(
            plan_id=plan.id,
            run_id=seeded_authority["run"].id,
            idempotency_key=f"short-assembly-{uuid4().hex}",
            principal=principal,
        )
    cleanup_time = instance.expires_at + timedelta(seconds=1)
    with live_engine.begin() as connection:
        principal = verified_principal(connection)
        service = EmployeeAssemblyService(connection)
        receipts = service.cleanup_expired(at=cleanup_time, principal=principal)
        with pytest.raises(EphemeralEmployeeUnavailable):
            service.get_active_instance(
                instance.id, at=cleanup_time, principal=principal
            )

    assert any(
        receipt.employee_instance_id == instance.id
        and receipt.receipt_kind == "CLEANED"
        for receipt in receipts
    )


def test_subrun_narrows_scope_budget_deadline_and_rejects_cycle(
    live_engine: Engine, seeded_authority: dict[str, object]
) -> None:
    from mate_kernel.runtime.contracts import DelegationEscalation, DelegationRequest
    from mate_tech_orchestrator.runtime.repository import RuntimeRepository

    run = seeded_authority["run"]
    with live_engine.begin() as connection:
        principal = verified_principal(connection)
        repository = RuntimeRepository(connection)
        subrun = repository.create_subrun(
            parent=repository.get_run(run.id, principal),
            request=DelegationRequest(
                employee_id="delegated-employee",
                employee_version_digest=run.employee_version_digest,
                scopes=frozenset({"orders.read"}),
                budget=20,
                deadline=run.deadline - timedelta(minutes=5),
                idempotency_key=f"subrun-{uuid4().hex}",
            ),
            principal=principal,
        )
        assert subrun.scopes < run.scopes
        assert subrun.budget < run.budget
        assert subrun.deadline < run.deadline
        with pytest.raises(DelegationEscalation, match="cycle"):
            repository.create_subrun(
                parent=repository.get_run(run.id, principal),
                request=DelegationRequest(
                    employee_id=run.employee_id,
                    employee_version_digest=run.employee_version_digest,
                    scopes=frozenset({"orders.read"}),
                    budget=20,
                    deadline=run.deadline - timedelta(minutes=5),
                    idempotency_key=f"cyclic-subrun-{uuid4().hex}",
                ),
                principal=principal,
            )
