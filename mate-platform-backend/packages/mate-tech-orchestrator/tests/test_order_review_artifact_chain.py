"""Pure Task 5 contract tests for the immutable order artifact chain.

This suite deliberately stops before provider/database execution.  It proves
that order evidence is bound to a report, an action plan is bound to that
report, and approval is bound to the exact immutable plan and policy facts.
"""

from __future__ import annotations

from datetime import UTC, datetime, timedelta
from uuid import UUID, uuid4

import pytest
from mate_kernel.artifact.contracts import (
    ActionPlan,
    ApprovalRecord,
    ExecutionReceipt,
    ReportArtifact,
    canonical_content_digest,
)
from mate_tech_orchestrator.order_review.artifacts import (
    DigestMismatch,
    OrderArtifactChain,
)
from mate_tech_orchestrator.order_review.source import OrderEvidence, OrderSnapshot

TENANT = UUID("10000000-0000-0000-0000-000000000001")
RUN = UUID("10000000-0000-0000-0000-000000000010")
ORDER = UUID("10000000-0000-0000-0000-000000000020")
REPORT = UUID("10000000-0000-0000-0000-000000000030")
PLAN = UUID("10000000-0000-0000-0000-000000000040")
APPROVAL = UUID("10000000-0000-0000-0000-000000000050")
NOW = datetime(2026, 9, 7, 8, 0, tzinfo=UTC)
DIGEST = "a" * 64
ACTION_VERSION = "b" * 64
POLICY = "c" * 64
SNAPSHOT = "d" * 64


def _snapshot() -> OrderSnapshot:
    return OrderSnapshot(
        tenant_id=TENANT,
        order_id=ORDER,
        order_version=7,
        source_watermark="orders:2026-09-07T07:59:00Z",
        captured_at=NOW,
        attributes={"status": "OVERDUE", "amount": 100},
    )


def _evidence() -> tuple[OrderEvidence, ...]:
    return (
        OrderEvidence(
            evidence_id=uuid4(),
            kind="order-row",
            digest=DIGEST,
            source_watermark="orders:2026-09-07T07:59:00Z",
        ),
    )


def _chain() -> tuple[OrderArtifactChain, ReportArtifact, ActionPlan, ApprovalRecord]:
    chain = OrderArtifactChain()
    report = chain.build_report(
        snapshot=_snapshot(),
        evidence=_evidence(),
        run_id=RUN,
        report_id=REPORT,
        envelope_digest=DIGEST,
        findings=({"order_id": str(ORDER), "finding": "payment overdue"},),
        created_at=NOW,
    )
    plan = chain.propose_follow_up(
        report=report,
        action_plan_id=PLAN,
        action_version_digest=ACTION_VERSION,
        parameters={"action": "follow_up_payment", "order_id": str(ORDER)},
        created_at=NOW,
        expires_at=NOW + timedelta(hours=1),
    )
    approval = chain.approve_action(
        plan=plan,
        approval_id=APPROVAL,
        approved_by="10000000-0000-0000-0000-000000000002",
        policy_version_digest=POLICY,
        created_at=NOW,
        expires_at=NOW + timedelta(minutes=30),
    )
    return chain, report, plan, approval


def test_report_binds_order_evidence_and_is_immutable() -> None:
    _, report, _, _ = _chain()

    assert report.evidence_digests == (DIGEST,)
    with pytest.raises(TypeError):
        report.findings[0]["finding"] = "changed"  # type: ignore[index]


def test_plan_binds_report_evidence_and_snapshot() -> None:
    _, report, plan, _ = _chain()

    assert plan.evidence_digest == report.digest
    assert plan.data_snapshot_digest == _snapshot().digest()
    assert plan.parameters["action"] == "follow_up_payment"


def test_approval_binds_exact_plan_parameter_evidence_and_policy() -> None:
    _, _, plan, approval = _chain()

    assert approval.action_plan_digest == plan.digest
    assert approval.parameter_digest == plan.parameter_digest
    assert approval.evidence_digest == plan.evidence_digest
    assert approval.data_snapshot_digest == plan.data_snapshot_digest
    assert approval.policy_version_digest == POLICY


def test_approval_rejects_modified_plan_digest() -> None:
    chain, _, plan, approval = _chain()
    changed = chain.propose_follow_up(
        report=_chain()[1],
        action_plan_id=uuid4(),
        action_version_digest=ACTION_VERSION,
        parameters={"action": "follow_up_payment", "order_id": str(ORDER), "days": 14},
        created_at=NOW,
        expires_at=NOW + timedelta(hours=1),
    )

    with pytest.raises(DigestMismatch):
        chain.assert_approval_matches(plan=changed, approval=approval)
    assert plan.digest != changed.digest


def test_approval_cannot_be_reissued_with_caller_selected_evidence() -> None:
    chain, _, plan, _ = _chain()

    forged = ApprovalRecord.issue(
        tenant_id=plan.tenant_id,
        approval_id=uuid4(),
        action_plan_digest=plan.digest,
        parameter_digest=plan.parameter_digest,
        evidence_digest="e" * 64,
        data_snapshot_digest=plan.data_snapshot_digest,
        policy_version_digest=POLICY,
        approved_by="10000000-0000-0000-0000-000000000002",
        allowed_uses=1,
        expires_at=NOW + timedelta(minutes=30),
        created_at=NOW,
    )

    with pytest.raises(DigestMismatch):
        chain.assert_approval_matches(plan=plan, approval=forged)


def test_plan_rejects_caller_selected_snapshot_digest() -> None:
    chain, report, _, _ = _chain()

    with pytest.raises(DigestMismatch):
        chain.propose_follow_up(
            report=report,
            action_plan_id=uuid4(),
            action_version_digest=ACTION_VERSION,
            parameters={"action": "follow_up_payment", "order_id": str(ORDER)},
            data_snapshot_digest="e" * 64,
            created_at=NOW,
            expires_at=NOW + timedelta(hours=1),
        )


def test_plan_rejects_cross_order_parameters() -> None:
    chain, report, _, _ = _chain()

    with pytest.raises(DigestMismatch):
        chain.propose_follow_up(
            report=report,
            action_plan_id=uuid4(),
            action_version_digest=ACTION_VERSION,
            parameters={
                "action": "follow_up_payment",
                "order_id": str(uuid4()),
            },
            created_at=NOW,
            expires_at=NOW + timedelta(hours=1),
        )


def test_plan_rejects_report_without_valid_run_binding() -> None:
    chain, _, _, _ = _chain()
    malformed_report = ReportArtifact.issue(
        tenant_id=str(TENANT),
        report_id=uuid4(),
        envelope_digest=DIGEST,
        findings=(
            {
                "order_id": str(ORDER),
                "snapshot_digest": _snapshot().digest(),
            },
        ),
        evidence_digests=(DIGEST,),
        created_at=NOW,
    )

    with pytest.raises(DigestMismatch):
        chain.propose_follow_up(
            report=malformed_report,
            action_plan_id=uuid4(),
            action_version_digest=ACTION_VERSION,
            parameters={"action": "follow_up_payment", "order_id": str(ORDER)},
            created_at=NOW,
            expires_at=NOW + timedelta(hours=1),
        )

    invalid_run_report = ReportArtifact.issue(
        tenant_id=str(TENANT),
        report_id=uuid4(),
        envelope_digest=DIGEST,
        findings=(
            {
                "order_id": str(ORDER),
                "run_id": "not-a-uuid",
                "snapshot_digest": _snapshot().digest(),
            },
        ),
        evidence_digests=(DIGEST,),
        created_at=NOW,
    )
    with pytest.raises(DigestMismatch):
        chain.propose_follow_up(
            report=invalid_run_report,
            action_plan_id=uuid4(),
            action_version_digest=ACTION_VERSION,
            parameters={"action": "follow_up_payment", "order_id": str(ORDER)},
            created_at=NOW,
            expires_at=NOW + timedelta(hours=1),
        )


def test_runtime_receipt_must_reference_approved_plan_and_approval() -> None:
    chain, _, plan, approval = _chain()
    receipt = ExecutionReceipt.issue(
        tenant_id=plan.tenant_id,
        receipt_id=uuid4(),
        action_plan_digest=plan.digest,
        approval_digest=approval.digest,
        idempotency_key="follow-up-1",
        status="SUCCEEDED",
        effect_reference="order-follow-up:case-1",
        occurred_at=NOW,
    )

    chain.assert_receipt_matches(plan=plan, approval=approval, receipt=receipt)

    forged = ExecutionReceipt.issue(
        tenant_id=plan.tenant_id,
        receipt_id=uuid4(),
        action_plan_digest=plan.digest,
        approval_digest="e" * 64,
        idempotency_key="follow-up-1",
        status="SUCCEEDED",
        effect_reference="order-follow-up:case-1",
        occurred_at=NOW,
    )
    with pytest.raises(DigestMismatch):
        chain.assert_receipt_matches(plan=plan, approval=approval, receipt=forged)


def test_runtime_receipt_rejects_approval_bound_to_a_different_plan() -> None:
    chain, _, plan, _ = _chain()
    foreign_approval = ApprovalRecord.issue(
        tenant_id=plan.tenant_id,
        approval_id=uuid4(),
        action_plan_digest="c" * 64,
        parameter_digest=plan.parameter_digest,
        evidence_digest=plan.evidence_digest,
        data_snapshot_digest=plan.data_snapshot_digest,
        policy_version_digest=POLICY,
        approved_by="10000000-0000-0000-0000-000000000002",
        allowed_uses=1,
        expires_at=NOW + timedelta(minutes=30),
        created_at=NOW,
    )
    receipt = ExecutionReceipt.issue(
        tenant_id=plan.tenant_id,
        receipt_id=uuid4(),
        action_plan_digest=plan.digest,
        approval_digest=foreign_approval.digest,
        idempotency_key="follow-up-foreign-plan",
        status="SUCCEEDED",
        effect_reference="order-follow-up:case-foreign-plan",
        occurred_at=NOW,
    )

    with pytest.raises(DigestMismatch):
        chain.assert_receipt_matches(plan=plan, approval=foreign_approval, receipt=receipt)


def test_cross_tenant_approval_and_receipt_are_rejected() -> None:
    chain, _, plan, approval = _chain()
    foreign_approval = ApprovalRecord.issue(
        tenant_id="20000000-0000-0000-0000-000000000001",
        approval_id=uuid4(),
        action_plan_digest=plan.digest,
        parameter_digest=plan.parameter_digest,
        evidence_digest=plan.evidence_digest,
        data_snapshot_digest=plan.data_snapshot_digest,
        policy_version_digest=POLICY,
        approved_by="20000000-0000-0000-0000-000000000002",
        allowed_uses=1,
        expires_at=NOW + timedelta(minutes=30),
        created_at=NOW,
    )
    with pytest.raises(DigestMismatch):
        chain.assert_approval_matches(plan=plan, approval=foreign_approval)

    foreign_receipt = ExecutionReceipt.issue(
        tenant_id="20000000-0000-0000-0000-000000000001",
        receipt_id=uuid4(),
        action_plan_digest=plan.digest,
        approval_digest=approval.digest,
        idempotency_key="follow-up-foreign",
        status="SUCCEEDED",
        effect_reference="order-follow-up:case-foreign",
        occurred_at=NOW,
    )
    with pytest.raises(DigestMismatch):
        chain.assert_receipt_matches(
            plan=plan, approval=approval, receipt=foreign_receipt
        )


def test_snapshot_digest_is_stable_and_changes_with_source_watermark() -> None:
    first = _snapshot().digest()
    changed = OrderSnapshot(
        tenant_id=TENANT,
        order_id=ORDER,
        order_version=7,
        source_watermark="orders:2026-09-07T08:00:00Z",
        captured_at=NOW,
        attributes={"status": "OVERDUE", "amount": 100},
    )

    assert first == _snapshot().digest()
    assert first != changed.digest()
    assert first == canonical_content_digest(
        "order-snapshot", "1.0", _snapshot().canonical_payload()
    )
