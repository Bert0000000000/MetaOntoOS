from __future__ import annotations

from concurrent.futures import ThreadPoolExecutor
from datetime import timedelta
from uuid import uuid4

import pytest
import sqlalchemy as sa
from conftest import DIGESTS, EMPLOYEE_A, set_runtime_context, verified_principal
from sqlalchemy import Engine


def _create_plan(
    connection: object,
    seeded_authority: dict[str, object],
    *,
    state: str = "APPROVED",
    expires_delta: timedelta = timedelta(minutes=30),
    approval_digest: str | None = None,
    claimed_human_grants: frozenset[str] = frozenset({"orders.read", "orders.write"}),
    claimed_employee_capabilities: frozenset[str] = frozenset(
        {"orders.read", "orders.write", "reports.create"}
    ),
    claimed_resource_policy_scopes: frozenset[str] = frozenset(
        {"orders.read", "reports.create"}
    ),
    claimed_plan_scopes: frozenset[str] = frozenset({"orders.read", "orders.write"}),
) -> object:
    from mate_kernel.artifact.contracts import ActionPlan, ApprovalRecord
    from mate_tech_orchestrator.employees.assembly import EmployeeAssemblyService
    from mate_tech_orchestrator.runtime.repository import ArtifactCoreRepository

    run = seeded_authority["run"]
    principal = verified_principal(connection)
    plan_key = f"plan-{uuid4().hex}"
    expires_at = seeded_authority["now"] + expires_delta
    budget = 50
    if approval_digest is None:
        parameters = {
            "operation": "assemble-employee",
            "plan_key": plan_key,
            "state": state,
            "run_id": str(run.id),
            "employee_id": str(EMPLOYEE_A),
            "employee_version_id": str(seeded_authority["version"].id),
            "employee_version_digest": run.employee_version_digest,
            "capability_catalog_digest": run.capability_catalog_digest,
            "knowledge_snapshot_digest": DIGESTS["knowledge"],
            "model_policy_digest": run.model_policy_digest,
            "memory_policy_digest": run.memory_policy_digest,
            "authorization_digest": run.authorization_digest,
            "policy_watermark": run.policy_watermark,
            "relationship_watermark": run.relationship_watermark,
            "revocation_watermark": run.revocation_watermark,
            "assignment_digest": run.assignment_digest,
            "resource_policy_digest": seeded_authority["policy_binding"].binding_digest,
            "human_grants": sorted(claimed_human_grants),
            "employee_capabilities": sorted(claimed_employee_capabilities),
            "resource_policy_scopes": sorted(claimed_resource_policy_scopes),
            "plan_scopes": sorted(claimed_plan_scopes),
            "run_scopes": sorted(run.scopes),
            "budget": str(budget),
            "run_deadline": run.deadline.isoformat().replace("+00:00", "Z"),
            "expires_at": expires_at.isoformat().replace("+00:00", "Z"),
        }
        action_plan = ActionPlan.issue(
            tenant_id=run.tenant_id,
            action_plan_id=uuid4(),
            run_id=run.id,
            action_version_digest=run.employee_version_digest,
            parameters=parameters,
            evidence_digest=run.ontology_digest,
            data_snapshot_digest=run.configuration_digest,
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
        plan_key=plan_key,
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
        human_grants=claimed_human_grants,
        employee_capabilities=claimed_employee_capabilities,
        resource_policy_scopes=claimed_resource_policy_scopes,
        plan_scopes=claimed_plan_scopes,
        budget=budget,
        expires_at=expires_at,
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


def test_forged_assembly_authority_claim_cannot_obtain_contract(
    live_engine: Engine, seeded_authority: dict[str, object]
) -> None:
    from mate_kernel.runtime.contracts import DelegationEscalation

    with (
        live_engine.begin() as connection,
        pytest.raises(DelegationEscalation, match="authoritative"),
    ):
        _create_plan(
            connection,
            seeded_authority,
            claimed_human_grants=frozenset({"orders.write"}),
            claimed_employee_capabilities=frozenset({"orders.write"}),
            claimed_resource_policy_scopes=frozenset({"orders.write"}),
            claimed_plan_scopes=frozenset({"orders.write"}),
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
            connection, seeded_authority, expires_delta=timedelta(seconds=2)
        )
        principal = verified_principal(connection)
        service = EmployeeAssemblyService(connection)
        assembly_key = f"short-assembly-{uuid4().hex}"
        instance, _ = service.assemble(
            plan_id=plan.id,
            run_id=seeded_authority["run"].id,
            idempotency_key=assembly_key,
            principal=principal,
        )
    with live_engine.begin() as connection:
        connection.execute(sa.text("SELECT pg_sleep(2.1)"))
        principal = verified_principal(connection)
        service = EmployeeAssemblyService(connection)
        receipts = service.cleanup_expired(
            run_id=seeded_authority["run"].id,
            lease=seeded_authority["lease"],
            principal=principal,
        )
        with pytest.raises(EphemeralEmployeeUnavailable):
            service.get_active_instance(
                instance.id,
                lease=seeded_authority["lease"],
                principal=principal,
            )
        with pytest.raises(EphemeralEmployeeUnavailable, match="historical"):
            service.assemble(
                plan_id=plan.id,
                run_id=seeded_authority["run"].id,
                idempotency_key=assembly_key,
                principal=principal,
            )

    assert any(
        receipt.employee_instance_id == instance.id
        and receipt.receipt_kind == "CLEANED"
        for receipt in receipts
    )


def test_caller_time_cannot_override_ephemeral_availability_or_cleanup(
    live_engine: Engine, seeded_authority: dict[str, object]
) -> None:
    from mate_tech_orchestrator.employees.assembly import EmployeeAssemblyService

    with live_engine.begin() as connection:
        plan = _create_plan(connection, seeded_authority)
        principal = verified_principal(connection)
        service = EmployeeAssemblyService(connection)
        instance, _ = service.assemble(
            plan_id=plan.id,
            run_id=seeded_authority["run"].id,
            idempotency_key=f"clock-assembly-{uuid4().hex}",
            principal=principal,
        )
        with pytest.raises(TypeError):
            service.get_active_instance(
                instance.id,
                lease=seeded_authority["lease"],
                at=instance.created_at - timedelta(days=1),
                principal=principal,
            )
        with pytest.raises(TypeError):
            service.cleanup_expired(
                run_id=seeded_authority["run"].id,
                lease=seeded_authority["lease"],
                at=instance.expires_at + timedelta(days=1),
                principal=principal,
            )


def test_watermark_advance_fails_closed_for_ephemeral_read_and_cleanup(
    live_engine: Engine, seeded_authority: dict[str, object]
) -> None:
    from mate_tech_orchestrator.employees.assembly import (
        EmployeeAssemblyService,
        EphemeralEmployeeUnavailable,
    )

    with live_engine.connect() as connection:
        transaction = connection.begin()
        try:
            principal = verified_principal(connection)
            service = EmployeeAssemblyService(connection)
            plan = _create_plan(connection, seeded_authority)
            assembly_key = f"watermark-assembly-{uuid4().hex}"
            instance, _ = service.assemble(
                plan_id=plan.id,
                run_id=seeded_authority["run"].id,
                idempotency_key=assembly_key,
                principal=principal,
            )
            set_runtime_context(connection, principal)
            connection.execute(
                sa.text(
                    "UPDATE policy_watermarks SET watermark_value = 14 "
                    "WHERE tenant_id = :tenant_id AND policy_key = 'runtime.authorization'"
                ),
                {"tenant_id": principal.tenant_id},
            )
            advanced = verified_principal(connection, policy_watermark="14")
            with pytest.raises(EphemeralEmployeeUnavailable):
                service.get_active_instance(
                    instance.id,
                    lease=seeded_authority["lease"],
                    principal=advanced,
                )
            with pytest.raises(EphemeralEmployeeUnavailable):
                service.cleanup_expired(
                    run_id=seeded_authority["run"].id,
                    lease=seeded_authority["lease"],
                    principal=advanced,
                )
            with pytest.raises(EphemeralEmployeeUnavailable, match="historical"):
                service.assemble(
                    plan_id=plan.id,
                    run_id=seeded_authority["run"].id,
                    idempotency_key=assembly_key,
                    principal=advanced,
                )
        finally:
            transaction.rollback()


@pytest.mark.parametrize(
    "session_update",
    [
        "state = 'CLOSED', state_version = state_version + 1",
        "relationship_watermark = 'stale-session-watermark'",
    ],
)
def test_business_session_authority_fails_closed_for_ephemeral_access(
    live_engine: Engine,
    seeded_authority: dict[str, object],
    session_update: str,
) -> None:
    from mate_tech_orchestrator.employees.assembly import (
        EmployeeAssemblyService,
        EphemeralEmployeeUnavailable,
    )

    with live_engine.connect() as connection:
        transaction = connection.begin()
        try:
            principal = verified_principal(connection)
            service = EmployeeAssemblyService(connection)
            plan = _create_plan(connection, seeded_authority)
            assembly_key = f"session-authority-assembly-{uuid4().hex}"
            instance, _ = service.assemble(
                plan_id=plan.id,
                run_id=seeded_authority["run"].id,
                idempotency_key=assembly_key,
                principal=principal,
            )
            set_runtime_context(connection, principal)
            connection.execute(
                sa.text(
                    f"UPDATE business_sessions SET {session_update}, updated_by = :actor "
                    "WHERE tenant_id = :tenant_id AND id = :id"
                ),
                {
                    "actor": principal.human_id,
                    "tenant_id": principal.tenant_id,
                    "id": seeded_authority["session"].id,
                },
            )
            with pytest.raises(EphemeralEmployeeUnavailable):
                service.get_active_instance(
                    instance.id,
                    lease=seeded_authority["lease"],
                    principal=principal,
                )
            with pytest.raises(EphemeralEmployeeUnavailable):
                service.cleanup_expired(
                    run_id=seeded_authority["run"].id,
                    lease=seeded_authority["lease"],
                    principal=principal,
                )
            with pytest.raises(EphemeralEmployeeUnavailable, match="historical"):
                service.assemble(
                    plan_id=plan.id,
                    run_id=seeded_authority["run"].id,
                    idempotency_key=assembly_key,
                    principal=principal,
                )
        finally:
            transaction.rollback()


def test_terminal_maintenance_cleans_ephemeral_at_run_deadline(
    live_engine: Engine, seeded_authority: dict[str, object]
) -> None:
    from mate_tech_orchestrator.employees.assembly import (
        EmployeeAssemblyService,
        EphemeralEmployeeUnavailable,
    )
    from mate_tech_orchestrator.runtime.repository import RuntimeMaintenanceRepository

    with live_engine.connect() as connection:
        transaction = connection.begin()
        try:
            principal = verified_principal(connection)
            service = EmployeeAssemblyService(connection)
            plan = _create_plan(connection, seeded_authority)
            instance, _ = service.assemble(
                plan_id=plan.id,
                run_id=seeded_authority["run"].id,
                idempotency_key=f"deadline-assembly-{uuid4().hex}",
                principal=principal,
            )
            set_runtime_context(connection, principal)
            connection.execute(
                sa.text(
                    "UPDATE employee_runs SET deadline = CURRENT_TIMESTAMP - interval '1 second', "
                    "updated_by = :actor WHERE tenant_id = :tenant_id AND id = :id"
                ),
                {
                    "actor": principal.human_id,
                    "tenant_id": principal.tenant_id,
                    "id": seeded_authority["run"].id,
                },
            )
            with pytest.raises(EphemeralEmployeeUnavailable):
                service.cleanup_expired(
                    run_id=seeded_authority["run"].id,
                    lease=seeded_authority["lease"],
                    principal=principal,
                )
            with (
                pytest.raises(sa.exc.DBAPIError, match="permission denied"),
                connection.begin_nested(),
            ):
                set_runtime_context(connection, principal)
                connection.exec_driver_sql("SET LOCAL ROLE metaplatform_runtime_app")
                connection.execute(
                    sa.text(
                        "UPDATE ephemeral_employee_instances SET state = 'CLEANED', "
                        "state_version = state_version + 1, revoked_at = CURRENT_TIMESTAMP, "
                        "updated_by = :actor WHERE tenant_id = :tenant_id AND id = :id"
                    ),
                    {
                        "actor": principal.human_id,
                        "tenant_id": principal.tenant_id,
                        "id": instance.id,
                    },
                )
            receipts = RuntimeMaintenanceRepository(connection).cleanup_run(
                run_id=seeded_authority["run"].id
            )
            assert any(
                receipt.employee_instance_id == instance.id for receipt in receipts
            )
            assert (
                connection.execute(
                    sa.text(
                        "SELECT state FROM ephemeral_employee_instances WHERE id = :id"
                    ),
                    {"id": instance.id},
                ).scalar_one()
                == "CLEANED"
            )
        finally:
            transaction.rollback()


def test_approved_assembly_plan_content_cannot_be_updated(
    live_engine: Engine, seeded_authority: dict[str, object]
) -> None:
    with live_engine.begin() as connection:
        plan = _create_plan(connection, seeded_authority)
    with (
        pytest.raises(sa.exc.DBAPIError, match="permission denied"),
        live_engine.begin() as connection,
    ):
        principal = verified_principal(connection)
        connection.execute(
            sa.text("SELECT set_config('app.tenant_id', :value, true)"),
            {"value": str(principal.tenant_id)},
        )
        connection.execute(
            sa.text("SELECT set_config('app.principal_id', :value, true)"),
            {"value": str(principal.human_id)},
        )
        connection.execute(
            sa.text("SELECT set_config('app.correlation_id', :value, true)"),
            {"value": str(principal.correlation_id)},
        )
        connection.exec_driver_sql("SET LOCAL ROLE metaplatform_runtime_app")
        connection.execute(
            sa.text(
                "UPDATE employee_assembly_plans SET budget = budget + 1, "
                "updated_by = :actor WHERE id = :id"
            ),
            {"actor": principal.human_id, "id": plan.id},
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
