"""Pure immutable order evidence → report → plan → approval composition.

The module owns no persistence and cannot mint an execution receipt.  Runtime
side-effect ownership remains in ``RuntimeRepository``; this boundary only
constructs and checks the immutable values consumed by that owner.
"""

from __future__ import annotations

from datetime import datetime
from uuid import UUID

from mate_kernel.artifact.contracts import (
    ActionPlan,
    ApprovalRecord,
    ExecutionReceipt,
    ReportArtifact,
)

from .source import OrderEvidence, OrderSnapshot


class DigestMismatch(ValueError):
    """An immutable artifact does not match its referenced predecessor."""


class OrderArtifactChain:
    """Build and verify the bounded, immutable order artifact chain."""

    def build_report(
        self,
        *,
        snapshot: OrderSnapshot,
        evidence: tuple[OrderEvidence, ...],
        run_id: UUID,
        report_id: UUID,
        envelope_digest: str,
        findings: tuple[object, ...],
        created_at: datetime,
    ) -> ReportArtifact:
        if not evidence:
            raise ValueError("at least one order evidence anchor is required")
        if any(item.source_watermark != snapshot.source_watermark for item in evidence):
            raise DigestMismatch("evidence source watermark does not match snapshot")
        bound_findings = (
            {
                "order_id": str(snapshot.order_id),
                "order_version": snapshot.order_version,
                "run_id": str(run_id),
                "source_watermark": snapshot.source_watermark,
                "snapshot_digest": snapshot.digest(),
            },
            *findings,
        )
        return ReportArtifact.issue(
            tenant_id=str(snapshot.tenant_id),
            report_id=report_id,
            envelope_digest=envelope_digest,
            findings=bound_findings,
            evidence_digests=tuple(item.digest for item in evidence),
            created_at=created_at,
        )

    def propose_follow_up(
        self,
        *,
        report: ReportArtifact,
        action_plan_id: UUID,
        action_version_digest: str,
        parameters: object,
        created_at: datetime,
        expires_at: datetime,
        data_snapshot_digest: str | None = None,
    ) -> ActionPlan:
        if not report.findings:
            raise DigestMismatch("report has no order snapshot binding")
        first = report.findings[0]
        snapshot_digest = first.get("snapshot_digest")
        bound_run_id = first.get("run_id")
        bound_order_id = first.get("order_id")
        if not isinstance(snapshot_digest, str):
            raise DigestMismatch("report has no canonical snapshot digest")
        if not isinstance(bound_run_id, str):
            raise DigestMismatch("report has no canonical run binding")
        try:
            run_id = UUID(bound_run_id)
        except ValueError as error:
            raise DigestMismatch("report run binding is not a UUID") from error
        if not isinstance(bound_order_id, str):
            raise DigestMismatch("report has no canonical order binding")
        if data_snapshot_digest is not None and data_snapshot_digest != snapshot_digest:
            raise DigestMismatch("caller snapshot digest does not match report binding")
        if not isinstance(parameters, dict) or parameters.get("action") != "follow_up_payment":
            raise ValueError("only follow_up_payment is supported by MVP1")
        if parameters.get("order_id") != bound_order_id:
            raise DigestMismatch("ActionPlan order_id does not match report binding")
        return ActionPlan.issue(
            tenant_id=report.tenant_id,
            action_plan_id=action_plan_id,
            run_id=run_id,
            action_version_digest=action_version_digest,
            parameters=parameters,
            evidence_digest=report.digest,
            data_snapshot_digest=snapshot_digest,
            expires_at=expires_at,
            created_at=created_at,
        )

    def approve_action(
        self,
        *,
        plan: ActionPlan,
        approval_id: UUID,
        approved_by: str,
        policy_version_digest: str,
        created_at: datetime,
        expires_at: datetime,
    ) -> ApprovalRecord:
        return ApprovalRecord.issue(
            tenant_id=plan.tenant_id,
            approval_id=approval_id,
            action_plan_digest=plan.digest,
            parameter_digest=plan.parameter_digest,
            evidence_digest=plan.evidence_digest,
            data_snapshot_digest=plan.data_snapshot_digest,
            policy_version_digest=policy_version_digest,
            approved_by=approved_by,
            allowed_uses=1,
            expires_at=expires_at,
            created_at=created_at,
        )

    def assert_approval_matches(
        self, *, plan: ActionPlan, approval: ApprovalRecord
    ) -> None:
        if (
            approval.tenant_id != plan.tenant_id
            or
            approval.action_plan_digest != plan.digest
            or approval.parameter_digest != plan.parameter_digest
            or approval.evidence_digest != plan.evidence_digest
            or approval.data_snapshot_digest != plan.data_snapshot_digest
        ):
            raise DigestMismatch("approval does not match immutable ActionPlan")

    def assert_receipt_matches(
        self,
        *,
        plan: ActionPlan,
        approval: ApprovalRecord,
        receipt: ExecutionReceipt,
    ) -> None:
        """Verify a Runtime-owned receipt remains bound to the approved chain."""

        self.assert_approval_matches(plan=plan, approval=approval)
        if (
            receipt.tenant_id != plan.tenant_id
            or approval.tenant_id != plan.tenant_id
            or
            receipt.action_plan_digest != plan.digest
            or receipt.approval_digest != approval.digest
        ):
            raise DigestMismatch("receipt does not match approved immutable chain")


__all__ = ["DigestMismatch", "OrderArtifactChain"]
