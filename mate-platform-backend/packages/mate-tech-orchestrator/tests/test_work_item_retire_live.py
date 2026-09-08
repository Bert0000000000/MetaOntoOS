"""Disposable PostgreSQL acceptance for the WorkItem retire lifecycle."""

from __future__ import annotations

from datetime import timedelta
from uuid import uuid4

import pytest
import sqlalchemy as sa
from conftest import verified_principal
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
