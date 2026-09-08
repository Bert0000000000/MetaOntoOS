"""Disposable PostgreSQL acceptance for the WorkItem retire lifecycle."""

from __future__ import annotations

from datetime import timedelta
from uuid import uuid4

import pytest
import sqlalchemy as sa
from conftest import DIGESTS, verified_principal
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
