from __future__ import annotations

from concurrent.futures import ThreadPoolExecutor
from datetime import timedelta
from typing import Any
from uuid import uuid4

import pytest
import sqlalchemy as sa
from conftest import DIGESTS, EMPLOYEE_A, set_runtime_context, verified_principal
from sqlalchemy import Engine


def _canonical_assembly_receipt_digest(receipt: Any) -> str:
    from mate_kernel.artifact.contracts import canonical_content_digest
    from mate_kernel.runtime.contracts import AssemblyReceipt

    return canonical_content_digest(
        AssemblyReceipt.digest_object_type,
        "1.1",
        {
            "kind": "ASSEMBLY_RECEIPT",
            "receipt_kind": receipt.receipt_kind,
            "id": str(receipt.id),
            "tenant_id": str(receipt.tenant_id),
            "run_id": str(receipt.run_id),
            "assembly_plan_id": str(receipt.assembly_plan_id),
            "employee_instance_id": str(receipt.employee_instance_id),
            "employee_version_digest": receipt.employee_version_digest,
            "capability_catalog_digest": receipt.capability_catalog_digest,
            "knowledge_snapshot_digest": receipt.knowledge_snapshot_digest,
            "model_policy_digest": receipt.model_policy_digest,
            "memory_policy_digest": receipt.memory_policy_digest,
            "authorization_digest": receipt.authorization_digest,
            "approval_digest": receipt.approval_digest,
            "created_at": receipt.created_at,
            "expires_at": receipt.expires_at,
        },
    )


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
        stored_digest, stored_fact_digest = connection.execute(
            sa.text("SELECT digest, fact_digest FROM assembly_receipts WHERE id = :id"),
            {"id": receipt.id},
        ).one()
        set_runtime_context(connection, principal)
        forged_id = uuid4()
        forged_key = f"receipt-kind-tamper-{forged_id.hex}"
        with (
            pytest.raises(
                sa.exc.DBAPIError,
                match="AssemblyReceipt digest does not match canonical content",
            ),
            connection.begin_nested(),
        ):
            connection.execute(
                sa.text(
                    "WITH source AS ("
                    "SELECT * FROM assembly_receipts WHERE id = :source_id"
                    "), candidate AS ("
                    "SELECT source.*, public.runtime_assembly_receipt_digest("
                    "'ASSEMBLED', :forged_id, tenant_id, run_id, assembly_plan_id, "
                    "employee_instance_id, employee_version_digest, "
                    "capability_catalog_digest, knowledge_snapshot_digest, "
                    "model_policy_digest, memory_policy_digest, authorization_digest, "
                    "approval_digest, created_at, expires_at) AS forged_digest "
                    "FROM source"
                    ") INSERT INTO assembly_receipts ("
                    "tenant_id, id, natural_key, idempotency_operation, idempotency_key, "
                    "fact_digest, created_at, created_by, updated_at, updated_by, "
                    "audit_event_id, outbox_event_id, run_id, assembly_plan_id, "
                    "employee_instance_id, receipt_kind, digest, employee_version_digest, "
                    "capability_catalog_digest, knowledge_snapshot_digest, "
                    "model_policy_digest, memory_policy_digest, authorization_digest, "
                    "approval_digest, expires_at"
                    ") SELECT tenant_id, :forged_id, :forged_key, 'tamper-test', "
                    ":forged_key, forged_digest, created_at, created_by, updated_at, "
                    "updated_by, NULL, NULL, run_id, assembly_plan_id, "
                    "employee_instance_id, 'CLEANED', forged_digest, "
                    "employee_version_digest, capability_catalog_digest, "
                    "knowledge_snapshot_digest, model_policy_digest, "
                    "memory_policy_digest, authorization_digest, approval_digest, "
                    "expires_at FROM candidate"
                ),
                {
                    "source_id": receipt.id,
                    "forged_id": forged_id,
                    "forged_key": forged_key,
                },
            )

    assert instance.scopes == frozenset({"orders.read"})
    assert receipt.schema_version == "1.1"
    assert receipt.receipt_kind == "ASSEMBLED"
    assert (
        stored_digest
        == stored_fact_digest
        == _canonical_assembly_receipt_digest(receipt)
    )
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
        replayed_receipts = service.cleanup_expired(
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

    receipt = next(
        receipt
        for receipt in receipts
        if receipt.employee_instance_id == instance.id
        and receipt.receipt_kind == "CLEANED"
    )
    replayed_receipt = next(
        replayed
        for replayed in replayed_receipts
        if replayed.employee_instance_id == instance.id
        and replayed.receipt_kind == "CLEANED"
    )
    expected_digest = _canonical_assembly_receipt_digest(receipt)
    with live_engine.begin() as connection:
        row = connection.execute(
            sa.text(
                "SELECT digest, fact_digest, created_at FROM assembly_receipts "
                "WHERE id = :id"
            ),
            {"id": receipt.id},
        ).one()
        revoked_at = connection.execute(
            sa.text(
                "SELECT revoked_at FROM ephemeral_employee_instances WHERE id = :id"
            ),
            {"id": instance.id},
        ).scalar_one()
    assert row.digest == row.fact_digest == expected_digest
    assert revoked_at == row.created_at == receipt.created_at
    assert replayed_receipt.id == receipt.id
    assert replayed_receipt.digest == receipt.digest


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
            receipt = next(
                receipt
                for receipt in receipts
                if receipt.employee_instance_id == instance.id
            )
            expected_digest = _canonical_assembly_receipt_digest(receipt)
            stored = connection.execute(
                sa.text(
                    "SELECT digest, fact_digest, created_at FROM assembly_receipts "
                    "WHERE id = :id"
                ),
                {"id": receipt.id},
            ).one()
            assert (
                connection.execute(
                    sa.text(
                        "SELECT state FROM ephemeral_employee_instances WHERE id = :id"
                    ),
                    {"id": instance.id},
                ).scalar_one()
                == "CLEANED"
            )
            assert stored.digest == stored.fact_digest == expected_digest
            assert (
                connection.execute(
                    sa.text(
                        "SELECT revoked_at FROM ephemeral_employee_instances WHERE id = :id"
                    ),
                    {"id": instance.id},
                ).scalar_one()
                == stored.created_at
                == receipt.created_at
            )
        finally:
            transaction.rollback()


@pytest.mark.parametrize(
    "ended_authority",
    [
        "terminal_run",
        "run_deadline",
        "session_closed",
        "session_stale",
        "assignment_revoked",
        "policy_binding_revoked",
        "stale_policy",
        "revoked_projection",
        "disabled_human",
        "disabled_employee",
    ],
)
def test_terminal_maintenance_cleans_every_ended_normal_authority_path(
    live_engine: Engine,
    seeded_authority: dict[str, object],
    ended_authority: str,
) -> None:
    from mate_tech_orchestrator.employees.assembly import EmployeeAssemblyService
    from mate_tech_orchestrator.runtime.repository import RuntimeMaintenanceRepository

    with live_engine.connect() as connection:
        transaction = connection.begin()
        try:
            principal = verified_principal(connection)
            plan = _create_plan(connection, seeded_authority)
            instance, _ = EmployeeAssemblyService(connection).assemble(
                plan_id=plan.id,
                run_id=seeded_authority["run"].id,
                idempotency_key=f"terminal-{ended_authority}-{uuid4().hex}",
                principal=principal,
            )
            set_runtime_context(connection, principal)
            if ended_authority == "terminal_run":
                connection.execute(
                    sa.text(
                        "UPDATE employee_runs SET state = 'SUCCEEDED', "
                        "state_version = state_version + 1, updated_by = :actor "
                        "WHERE tenant_id = :tenant_id AND id = :id"
                    ),
                    {
                        "actor": principal.human_id,
                        "tenant_id": principal.tenant_id,
                        "id": seeded_authority["run"].id,
                    },
                )
            elif ended_authority == "run_deadline":
                connection.execute(
                    sa.text(
                        "UPDATE employee_runs SET deadline = CURRENT_TIMESTAMP - interval '1 second', "
                        "state_version = state_version + 1, updated_by = :actor "
                        "WHERE tenant_id = :tenant_id AND id = :id"
                    ),
                    {
                        "actor": principal.human_id,
                        "tenant_id": principal.tenant_id,
                        "id": seeded_authority["run"].id,
                    },
                )
            elif ended_authority == "session_closed":
                connection.execute(
                    sa.text(
                        "UPDATE business_sessions SET state = 'CLOSED', "
                        "state_version = state_version + 1, updated_by = :actor "
                        "WHERE tenant_id = :tenant_id AND id = :id"
                    ),
                    {
                        "actor": principal.human_id,
                        "tenant_id": principal.tenant_id,
                        "id": seeded_authority["session"].id,
                    },
                )
            elif ended_authority == "session_stale":
                connection.execute(
                    sa.text(
                        "UPDATE business_sessions SET authorization_digest = :digest, "
                        "state_version = state_version + 1, updated_by = :actor "
                        "WHERE tenant_id = :tenant_id AND id = :id"
                    ),
                    {
                        "digest": "f" * 64,
                        "actor": principal.human_id,
                        "tenant_id": principal.tenant_id,
                        "id": seeded_authority["session"].id,
                    },
                )
            elif ended_authority == "assignment_revoked":
                connection.execute(
                    sa.text(
                        "UPDATE employee_assignments SET state = 'REVOKED', "
                        "state_version = state_version + 1, updated_by = :actor "
                        "WHERE tenant_id = :tenant_id AND id = :id"
                    ),
                    {
                        "actor": principal.human_id,
                        "tenant_id": principal.tenant_id,
                        "id": seeded_authority["assignment"].id,
                    },
                )
            elif ended_authority == "policy_binding_revoked":
                connection.execute(
                    sa.text(
                        "UPDATE employee_policy_bindings SET state = 'REVOKED', "
                        "state_version = state_version + 1, updated_by = :actor "
                        "WHERE tenant_id = :tenant_id AND id = :id"
                    ),
                    {
                        "actor": principal.human_id,
                        "tenant_id": principal.tenant_id,
                        "id": seeded_authority["policy_binding"].id,
                    },
                )
            elif ended_authority == "stale_policy":
                connection.execute(
                    sa.text(
                        "UPDATE policy_watermarks SET watermark_value = watermark_value + 1 "
                        "WHERE tenant_id = :tenant_id "
                        "AND policy_key = 'runtime.authorization'"
                    ),
                    {"tenant_id": principal.tenant_id},
                )
            elif ended_authority == "revoked_projection":
                revocation_id = uuid4()
                # 0003b intentionally denies application-role INSERT on
                # control-plane resources. Seed this revocation fact from
                # the database-owner bootstrap connection; constrained
                # role behavior is covered by the negative ACL tests.
                connection.execute(
                    sa.text(
                        "INSERT INTO projection_revocations "
                        "(tenant_id, id, resource_id, version, status, created_by, updated_by, "
                        "digest, idempotency_operation, idempotency_key, natural_key, payload, "
                        "audience, session_key, revocation_scope) VALUES "
                        "(:tenant_id, :id, :id, 1, 'PUBLISHED', :actor, :actor, :digest, "
                        "'publish', :key, :key, jsonb_build_object("
                        "'projection_digest', CAST(:projection AS text)), "
                        "'runtime', :key, 'projection')"
                    ),
                    {
                        "tenant_id": principal.tenant_id,
                        "id": revocation_id,
                        "actor": principal.human_id,
                        "digest": "c" * 64,
                        "key": f"terminal-projection-{revocation_id}",
                        "projection": seeded_authority["control_plane"][
                            "projection"
                        ].digest,
                    },
                )
                connection.exec_driver_sql("RESET ROLE")
            elif ended_authority == "disabled_human":
                connection.execute(
                    sa.text(
                        "UPDATE platform_subjects SET is_enabled = false "
                        "WHERE tenant_id = :tenant_id AND subject_id = :subject_id"
                    ),
                    {
                        "tenant_id": principal.tenant_id,
                        "subject_id": principal.human_id,
                    },
                )
            else:
                connection.execute(
                    sa.text(
                        "UPDATE platform_subjects SET is_enabled = false "
                        "WHERE tenant_id = :tenant_id AND subject_id = :subject_id"
                    ),
                    {
                        "tenant_id": principal.tenant_id,
                        "subject_id": principal.employee_id,
                    },
                )

            receipts = RuntimeMaintenanceRepository(connection).cleanup_run(
                run_id=seeded_authority["run"].id
            )
            receipt = next(
                receipt
                for receipt in receipts
                if receipt.employee_instance_id == instance.id
            )
            state, revoked_at = connection.execute(
                sa.text(
                    "SELECT state, revoked_at FROM ephemeral_employee_instances WHERE id = :id"
                ),
                {"id": instance.id},
            ).one()
            assert state == "CLEANED"
            assert revoked_at == receipt.created_at
            assert receipt.digest == _canonical_assembly_receipt_digest(receipt)
            assert (
                connection.execute(
                    sa.text("SELECT fact_digest FROM assembly_receipts WHERE id = :id"),
                    {"id": receipt.id},
                ).scalar_one()
                == receipt.digest
            )
        finally:
            transaction.rollback()


def test_maintenance_preserves_ephemeral_during_handoff_gap_and_successor_lease(
    live_engine: Engine, seeded_authority: dict[str, object]
) -> None:
    from mate_tech_orchestrator.employees.assembly import EmployeeAssemblyService
    from mate_tech_orchestrator.runtime.repository import (
        RuntimeMaintenanceRepository,
        RuntimeRepository,
    )
    from mate_tech_orchestrator.runtime.service import RuntimeService

    with live_engine.connect() as connection:
        transaction = connection.begin()
        try:
            principal = verified_principal(connection)
            plan = _create_plan(connection, seeded_authority)
            instance, _ = EmployeeAssemblyService(connection).assemble(
                plan_id=plan.id,
                run_id=seeded_authority["run"].id,
                idempotency_key=f"handoff-{uuid4().hex}",
                principal=principal,
            )
            runtime = RuntimeService(RuntimeRepository(connection), principal=principal)
            runtime.revoke_host_session(
                host_session_id=seeded_authority["host"].id,
                idempotency_key=f"handoff-old-host-{uuid4().hex}",
            )

            with (
                pytest.raises(
                    sa.exc.DBAPIError, match="run-scoped authority remains resumable"
                ),
                connection.begin_nested(),
            ):
                RuntimeMaintenanceRepository(connection).cleanup_run(
                    run_id=seeded_authority["run"].id
                )
            assert (
                connection.execute(
                    sa.text(
                        "SELECT state FROM ephemeral_employee_instances WHERE id = :id"
                    ),
                    {"id": instance.id},
                ).scalar_one()
                == "ACTIVE"
            )

            successor = runtime.open_host_session(
                business_session_id=seeded_authority["session"].id,
                host="hermes",
                host_version="2026.09",
                connector_instance_id=uuid4(),
                ttl=timedelta(hours=1),
                idempotency_key=f"handoff-successor-{uuid4().hex}",
            )
            current_epoch = connection.execute(
                sa.text("SELECT lease_epoch FROM employee_runs WHERE id = :id"),
                {"id": seeded_authority["run"].id},
            ).scalar_one()
            successor_lease = runtime.acquire_lease(
                seeded_authority["run"].id,
                successor.id,
                current_epoch,
                timedelta(minutes=30),
            )
            with (
                pytest.raises(
                    sa.exc.DBAPIError, match="run-scoped authority remains resumable"
                ),
                connection.begin_nested(),
            ):
                RuntimeMaintenanceRepository(connection).cleanup_run(
                    run_id=seeded_authority["run"].id
                )

            state, successor_state, successor_revoked_at, run_epoch = (
                connection.execute(
                    sa.text(
                        "SELECT instance.state, host.state, lease.revoked_at, run.lease_epoch "
                        "FROM ephemeral_employee_instances instance "
                        "JOIN employee_runs run ON run.tenant_id = instance.tenant_id "
                        "AND run.id = instance.run_id "
                        "JOIN execution_leases lease ON lease.tenant_id = run.tenant_id "
                        "AND lease.run_id = run.id AND lease.epoch = run.lease_epoch "
                        "JOIN host_sessions host ON host.tenant_id = lease.tenant_id "
                        "AND host.id = lease.host_session_id "
                        "WHERE instance.id = :instance_id AND host.id = :host_id"
                    ),
                    {"instance_id": instance.id, "host_id": successor.id},
                ).one()
            )
            assert state == "ACTIVE"
            assert successor_state == "ACTIVE"
            assert successor_revoked_at is None
            assert run_epoch == successor_lease.epoch
        finally:
            transaction.rollback()


@pytest.mark.parametrize("replay_after_successor", [False, True])
@pytest.mark.parametrize("preserve_unexpired_instance", [False, True])
def test_ttl_maintenance_receipt_replays_across_resumable_handoff(
    live_engine: Engine,
    seeded_authority: dict[str, object],
    replay_after_successor: bool,
    preserve_unexpired_instance: bool,
) -> None:
    from mate_tech_orchestrator.employees.assembly import EmployeeAssemblyService
    from mate_tech_orchestrator.runtime.repository import (
        RuntimeMaintenanceRepository,
        RuntimeRepository,
    )
    from mate_tech_orchestrator.runtime.service import RuntimeService

    run_id = seeded_authority["run"].id
    preserved = None
    with live_engine.begin() as connection:
        principal = verified_principal(connection)
        service = EmployeeAssemblyService(connection)
        if preserve_unexpired_instance:
            plan = _create_plan(connection, seeded_authority)
            preserved, _ = service.assemble(
                plan_id=plan.id,
                run_id=run_id,
                idempotency_key=f"handoff-preserved-{uuid4().hex}",
                principal=principal,
            )
        plan = _create_plan(
            connection, seeded_authority, expires_delta=timedelta(seconds=2)
        )
        expired, _ = service.assemble(
            plan_id=plan.id,
            run_id=run_id,
            idempotency_key=f"handoff-expired-{uuid4().hex}",
            principal=principal,
        )
        RuntimeService(
            RuntimeRepository(connection), principal=principal
        ).revoke_host_session(
            host_session_id=seeded_authority["host"].id,
            idempotency_key=f"ttl-handoff-old-host-{uuid4().hex}",
        )
    with live_engine.begin() as connection:
        connection.execute(sa.text("SELECT pg_sleep(2.1)"))
        receipts = RuntimeMaintenanceRepository(connection).cleanup_run(run_id=run_id)
        assert len(receipts) == 1
        receipt = receipts[0]
        assert receipt.employee_instance_id == expired.id
        assert receipt.digest == _canonical_assembly_receipt_digest(receipt)
        assert (
            connection.execute(
                sa.text("SELECT fact_digest FROM assembly_receipts WHERE id = :id"),
                {"id": receipt.id},
            ).scalar_one()
            == receipt.digest
        )

    # Commit the cleanup before retrying: a lost response must replay persisted evidence.
    with live_engine.begin() as connection:
        if replay_after_successor:
            principal = verified_principal(connection)
            runtime = RuntimeService(RuntimeRepository(connection), principal=principal)
            successor = runtime.open_host_session(
                business_session_id=seeded_authority["session"].id,
                host="hermes",
                host_version="2026.09",
                connector_instance_id=uuid4(),
                ttl=timedelta(hours=1),
                idempotency_key=f"ttl-handoff-successor-{uuid4().hex}",
            )
            current_epoch = connection.execute(
                sa.text("SELECT lease_epoch FROM employee_runs WHERE id = :id"),
                {"id": run_id},
            ).scalar_one()
            successor_lease = runtime.acquire_lease(
                run_id, successor.id, current_epoch, timedelta(minutes=30)
            )
            assert successor_lease.epoch > seeded_authority["lease"].epoch

    with live_engine.begin() as connection:
        tables = (
            "employee_runs",
            "ephemeral_employee_instances",
            "host_sessions",
            "execution_leases",
            "assembly_receipts",
            "runtime_commands",
            "runtime_outbox",
            "audit_events",
            "outbox_events",
        )
        # Full stored facts include row counts, state versions, epochs and audit evidence.
        before = {
            table: connection.exec_driver_sql(
                f"SELECT to_jsonb(fact) FROM {table} fact ORDER BY to_jsonb(fact)::text"
            )
            .scalars()
            .all()
            for table in tables
        }
        replayed = RuntimeMaintenanceRepository(connection).cleanup_run(run_id=run_id)
        assert [(item.id, item.digest) for item in replayed] == [
            (receipt.id, receipt.digest)
        ]
        after = {
            table: connection.exec_driver_sql(
                f"SELECT to_jsonb(fact) FROM {table} fact ORDER BY to_jsonb(fact)::text"
            )
            .scalars()
            .all()
            for table in tables
        }
        assert after == before
        instances = {item["id"]: item for item in after["ephemeral_employee_instances"]}
        assert instances[str(expired.id)]["state"] == "CLEANED"
        assert instances[str(expired.id)]["state_version"] == 1
        if preserved is not None:
            assert instances[str(preserved.id)]["state"] == "ACTIVE"
            assert instances[str(preserved.id)]["state_version"] == 0
            assert instances[str(preserved.id)]["revoked_at"] is None
        if replay_after_successor:
            hosts = {item["id"]: item for item in after["host_sessions"]}
            assert hosts[str(successor.id)]["state"] == "ACTIVE"
            leases = {item["id"]: item for item in after["execution_leases"]}
            assert leases[str(successor_lease.lease_id)]["revoked_at"] is None
            runs = {item["id"]: item for item in after["employee_runs"]}
            assert runs[str(run_id)]["lease_epoch"] == successor_lease.epoch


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
