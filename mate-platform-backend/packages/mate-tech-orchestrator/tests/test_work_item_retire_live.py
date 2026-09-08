"""Disposable PostgreSQL acceptance for the WorkItem retire lifecycle."""

from __future__ import annotations

from concurrent.futures import ThreadPoolExecutor
from datetime import timedelta
from threading import Barrier
from uuid import uuid4

import pytest
import sqlalchemy as sa
from conftest import DIGESTS, set_runtime_context, verified_principal
from mate_tech_orchestrator.runtime.repository import (
    RuntimeRepository,
    WorkItemLifecycleConflict,
)
from sqlalchemy import Engine


def test_cancel_impact_digest_cas_replay_and_command_fact(
    live_engine: Engine, seeded_authority: dict[str, object]
) -> None:
    session = seeded_authority["session"]
    instance = seeded_authority["instance"]
    now = seeded_authority["now"]
    with live_engine.begin() as connection:
        principal = verified_principal(connection)
        repository = RuntimeRepository(connection)
        item = repository.create_work_item(
            business_session_id=session.id,
            work_item_key=f"retire-live-{uuid4().hex}",
            assigned_employee_instance_id=instance.id,
            scopes=frozenset({"orders.read"}),
            budget=10,
            deadline=now + timedelta(hours=1),
            idempotency_key=f"retire-live-create-{uuid4().hex}",
            principal=principal,
        )
        report = repository.get_work_item_impact(item.id, principal)
        idempotency_key = f"retire-live-cancel-{uuid4().hex}"
        cancelled = repository.retire_work_item(
            action="cancel",
            work_item_id=item.id,
            expected_state_version=item.state_version,
            impact_report_digest=report.impact_report_digest,
            idempotency_key=idempotency_key,
            principal=principal,
        )
        replay = repository.retire_work_item(
            action="cancel",
            work_item_id=item.id,
            expected_state_version=item.state_version,
            impact_report_digest=report.impact_report_digest,
            idempotency_key=idempotency_key,
            principal=principal,
        )

        assert cancelled.state == "CANCELLED"
        assert replay == cancelled
        ledger = connection.execute(
            sa.text(
                "SELECT result_state, result_state_version, impact_report_digest "
                "FROM work_item_lifecycle_commands WHERE tenant_id = :tenant_id "
                "AND work_item_id = :work_item_id"
            ),
            {"tenant_id": item.tenant_id, "work_item_id": item.id},
        ).mappings().one()
        assert ledger["result_state"] == "CANCELLED"
        assert ledger["result_state_version"] == 1
        assert ledger["impact_report_digest"] == report.impact_report_digest

        archived_report = repository.get_work_item_impact(item.id, principal)
        archived = repository.retire_work_item(
            action="archive",
            work_item_id=item.id,
            expected_state_version=cancelled.state_version,
            impact_report_digest=archived_report.impact_report_digest,
            idempotency_key=f"retire-live-archive-{uuid4().hex}",
            principal=principal,
        )
        assert archived.state == "ARCHIVED"
        assert archived.state_version == 2


def test_stale_impact_digest_is_rejected_before_side_effect(
    live_engine: Engine, seeded_authority: dict[str, object]
) -> None:
    session = seeded_authority["session"]
    instance = seeded_authority["instance"]
    now = seeded_authority["now"]
    with live_engine.begin() as connection:
        principal = verified_principal(connection)
        repository = RuntimeRepository(connection)
        item = repository.create_work_item(
            business_session_id=session.id,
            work_item_key=f"retire-live-stale-{uuid4().hex}",
            assigned_employee_instance_id=instance.id,
            scopes=frozenset({"orders.read"}),
            budget=10,
            deadline=now + timedelta(hours=1),
            idempotency_key=f"retire-live-create-{uuid4().hex}",
            principal=principal,
        )
        report = repository.get_work_item_impact(item.id, principal)

        with pytest.raises(
            WorkItemLifecycleConflict, match="WORK_ITEM_IMPACT_REPORT_STALE"
        ):
            repository.retire_work_item(
                action="cancel",
                work_item_id=item.id,
                expected_state_version=item.state_version,
                impact_report_digest="0" * 64,
                idempotency_key=f"retire-live-stale-{uuid4().hex}",
                principal=principal,
            )

        current = repository.get_work_item(item.id, principal)
        assert current.state == "OPEN"
        assert current.state_version == report.state_version


def test_close_rejects_active_run_and_unmet_dependency(
    live_engine: Engine, seeded_authority: dict[str, object]
) -> None:
    session = seeded_authority["session"]
    instance = seeded_authority["instance"]
    version = seeded_authority["version"]
    assignment = seeded_authority["assignment"]
    now = seeded_authority["now"]
    with live_engine.begin() as connection:
        principal = verified_principal(connection)
        repository = RuntimeRepository(connection)

        active_item = repository.create_work_item(
            business_session_id=session.id,
            work_item_key=f"retire-live-active-{uuid4().hex}",
            assigned_employee_instance_id=instance.id,
            scopes=frozenset({"orders.read"}),
            budget=10,
            deadline=now + timedelta(hours=1),
            idempotency_key=f"retire-live-active-create-{uuid4().hex}",
            principal=principal,
        )
        repository.create_run(
            run_key=f"retire-live-active-run-{uuid4().hex}",
            business_session_id=session.id,
            work_item_id=active_item.id,
            employee_instance_id=instance.id,
            employee_version_id=version.id,
            employee_version_digest=version.digest,
            assignment_id=assignment.id,
            assignment_digest=assignment.digest,
            ontology_digest=DIGESTS["ontology"],
            model_policy_digest=DIGESTS["model"],
            knowledge_policy_digest=DIGESTS["knowledge"],
            memory_policy_digest=DIGESTS["memory"],
            capability_catalog_digest=DIGESTS["catalog"],
            configuration_digest=DIGESTS["configuration"],
            scopes=active_item.scopes,
            budget=active_item.budget,
            deadline=active_item.deadline,
            idempotency_key=f"retire-live-active-run-{uuid4().hex}",
            principal=principal,
        )
        active_report = repository.get_work_item_impact(active_item.id, principal)
        with pytest.raises(
            WorkItemLifecycleConflict, match="WORK_ITEM_ACTIVE_RUN"
        ):
            repository.retire_work_item(
                action="close",
                work_item_id=active_item.id,
                expected_state_version=active_item.state_version,
                impact_report_digest=active_report.impact_report_digest,
                idempotency_key=f"retire-live-active-close-{uuid4().hex}",
                principal=principal,
            )

        prerequisite = repository.create_work_item(
            business_session_id=session.id,
            work_item_key=f"retire-live-prerequisite-{uuid4().hex}",
            assigned_employee_instance_id=instance.id,
            scopes=frozenset({"orders.read"}),
            budget=10,
            deadline=now + timedelta(hours=1),
            idempotency_key=f"retire-live-prerequisite-create-{uuid4().hex}",
            principal=principal,
        )
        dependent = repository.create_work_item(
            business_session_id=session.id,
            work_item_key=f"retire-live-dependent-{uuid4().hex}",
            assigned_employee_instance_id=instance.id,
            scopes=frozenset({"orders.read"}),
            budget=10,
            deadline=now + timedelta(hours=1),
            dependency_ids=(prerequisite.id,),
            idempotency_key=f"retire-live-dependent-create-{uuid4().hex}",
            principal=principal,
        )
        dependent_report = repository.get_work_item_impact(dependent.id, principal)
        assert "UNSATISFIED_DEPENDENCY" in dependent_report.blockers
        with pytest.raises(
            WorkItemLifecycleConflict, match="WORK_ITEM_DEPENDENCY_UNMET"
        ):
            repository.retire_work_item(
                action="close",
                work_item_id=dependent.id,
                expected_state_version=dependent.state_version,
                impact_report_digest=dependent_report.impact_report_digest,
                idempotency_key=f"retire-live-dependent-close-{uuid4().hex}",
                principal=principal,
            )


def test_residual_active_lease_blocks_lifecycle_after_run_terminal(
    live_engine: Engine, seeded_authority: dict[str, object]
) -> None:
    item = seeded_authority["item"]
    run = seeded_authority["run"]
    with live_engine.begin() as connection:
        principal = verified_principal(connection)
        repository = RuntimeRepository(connection)
        set_runtime_context(connection, principal)
        connection.execute(
            sa.text(
                "UPDATE employee_runs SET state = 'SUCCEEDED' "
                "WHERE tenant_id = :tenant_id AND id = :run_id"
            ),
            {"tenant_id": item.tenant_id, "run_id": run.id},
        )
        report = repository.get_work_item_impact(item.id, principal)
        assert "ACTIVE_RUN" in report.blockers
        with pytest.raises(WorkItemLifecycleConflict, match="WORK_ITEM_ACTIVE_RUN"):
            repository.retire_work_item(
                action="cancel",
                work_item_id=item.id,
                expected_state_version=item.state_version,
                impact_report_digest=report.impact_report_digest,
                idempotency_key=f"retire-live-residual-lease-{uuid4().hex}",
                principal=principal,
            )


def test_database_insert_guard_rejects_forged_employee_subject(
    live_engine: Engine, seeded_authority: dict[str, object]
) -> None:
    session = seeded_authority["session"]
    instance = seeded_authority["instance"]
    now = seeded_authority["now"]
    with live_engine.begin() as connection:
        principal = verified_principal(connection)
        repository = RuntimeRepository(connection)
        item = repository.create_work_item(
            business_session_id=session.id,
            work_item_key=f"retire-live-trigger-{uuid4().hex}",
            assigned_employee_instance_id=instance.id,
            scopes=frozenset({"orders.read"}),
            budget=10,
            deadline=now + timedelta(hours=1),
            idempotency_key=f"retire-live-trigger-create-{uuid4().hex}",
            principal=principal,
        )
        report = repository.get_work_item_impact(item.id, principal)
        cancelled = repository.retire_work_item(
            action="cancel",
            work_item_id=item.id,
            expected_state_version=item.state_version,
            impact_report_digest=report.impact_report_digest,
            idempotency_key=f"retire-live-trigger-cancel-{uuid4().hex}",
            principal=principal,
        )
        command_row = connection.execute(
            sa.text(
                "SELECT business_session_id, action, command_digest, "
                "expected_state, expected_state_version, result_state, "
                "result_state_version, impact_report_digest, policy_watermark, "
                "relationship_watermark, revocation_watermark, result_fact_digest "
                "FROM work_item_lifecycle_commands WHERE work_item_id = :work_item_id"
            ),
            {"work_item_id": item.id},
        ).mappings().one()
        set_runtime_context(connection, principal)
        connection.exec_driver_sql("SET LOCAL ROLE metaplatform_runtime_app")
        with pytest.raises(sa.exc.DBAPIError, match="actor authority mismatch"):
            connection.execute(
                sa.text(
                    "INSERT INTO work_item_lifecycle_commands "
                    "(tenant_id, business_session_id, work_item_id, action, command_digest, "
                    "idempotency_key, expected_state, expected_state_version, result_state, "
                    "result_state_version, impact_report_digest, human_subject_id, employee_subject_id, "
                    "policy_watermark, relationship_watermark, revocation_watermark, result_fact_digest) "
                    "VALUES (:tenant_id, :business_session_id, :work_item_id, :action, :command_digest, "
                    ":idempotency_key, :expected_state, :expected_state_version, :result_state, "
                    ":result_state_version, :impact_report_digest, :human_subject_id, :employee_subject_id, "
                    ":policy_watermark, :relationship_watermark, :revocation_watermark, :result_fact_digest)"
                ),
                {
                    "tenant_id": item.tenant_id,
                    "business_session_id": session.id,
                    "work_item_id": item.id,
                    "action": command_row["action"],
                    "command_digest": "a" * 64,
                    "idempotency_key": f"retire-live-trigger-forged-{uuid4().hex}",
                    "expected_state": command_row["expected_state"],
                    "expected_state_version": command_row["expected_state_version"],
                    "result_state": command_row["result_state"],
                    "result_state_version": command_row["result_state_version"],
                    "impact_report_digest": command_row["impact_report_digest"],
                    "human_subject_id": principal.human_id,
                    "employee_subject_id": principal.human_id,
                    "policy_watermark": command_row["policy_watermark"],
                    "relationship_watermark": command_row["relationship_watermark"],
                    "revocation_watermark": command_row["revocation_watermark"],
                    "result_fact_digest": "b" * 64,
                },
            )
        assert cancelled.state == "CANCELLED"


def test_concurrent_retire_has_one_commit_and_one_fail_closed_result(
    live_engine: Engine, seeded_authority: dict[str, object]
) -> None:
    session = seeded_authority["session"]
    instance = seeded_authority["instance"]
    now = seeded_authority["now"]
    with live_engine.begin() as connection:
        principal = verified_principal(connection)
        repository = RuntimeRepository(connection)
        item = repository.create_work_item(
            business_session_id=session.id,
            work_item_key=f"retire-live-concurrent-{uuid4().hex}",
            assigned_employee_instance_id=instance.id,
            scopes=frozenset({"orders.read"}),
            budget=10,
            deadline=now + timedelta(hours=1),
            idempotency_key=f"retire-live-concurrent-create-{uuid4().hex}",
            principal=principal,
        )
        report = repository.get_work_item_impact(item.id, principal)

    barrier = Barrier(2)

    def transition(index: int) -> tuple[str, str]:
        try:
            with live_engine.begin() as connection:
                worker_principal = verified_principal(connection)
                barrier.wait(timeout=10)
                result = RuntimeRepository(connection).retire_work_item(
                    action="cancel",
                    work_item_id=item.id,
                    expected_state_version=item.state_version,
                    impact_report_digest=report.impact_report_digest,
                    idempotency_key=f"retire-live-concurrent-{index}-{uuid4().hex}",
                    principal=worker_principal,
                )
                return ("committed", result.state)
        except Exception as exc:  # noqa: BLE001 - assert the fail-closed race result
            return ("rejected", str(exc))

    with ThreadPoolExecutor(max_workers=2) as executor:
        results = list(executor.map(transition, (1, 2)))

    assert [result[0] for result in results].count("committed") == 1
    assert [result[0] for result in results].count("rejected") == 1
    assert any(
        "WORK_ITEM_IMPACT_REPORT_STALE" in result[1]
        or "expected WorkItem state version is stale" in result[1]
        for result in results
        if result[0] == "rejected"
    )
    with live_engine.connect() as connection:
        assert connection.execute(
            sa.text(
                "SELECT count(*) FROM work_item_lifecycle_commands "
                "WHERE work_item_id = :work_item_id"
            ),
            {"work_item_id": item.id},
        ).scalar_one() == 1
