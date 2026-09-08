"""Prepare an order work context through the single Runtime authority.

This adapter deliberately has no action-execution method.  Approval consumption,
side-effect reservation/finalization, and Receipt production remain owned by
their respective shared Runtime/Control owner seams.
"""

from __future__ import annotations

from dataclasses import dataclass, replace
from datetime import datetime, timedelta
from decimal import Decimal
from typing import Protocol, cast
from uuid import UUID

from mate_kernel.artifact.contracts import canonical_content_digest
from mate_kernel.runtime.contracts import (
    BusinessSession,
    EmployeeRun,
    HostSession,
    LeaseToken,
)
from mate_tech_orchestrator.repositories.sql_store import VerifiedRuntimePrincipal
from mate_tech_orchestrator.runtime.repository import RuntimeResourceNotFound
from mate_tech_orchestrator.runtime.service import RuntimeService


class RuntimeWorkItemView(Protocol):
    """Stable read-only projection consumed from RuntimeService."""

    id: UUID
    tenant_id: UUID
    business_session_id: UUID


@dataclass(frozen=True, slots=True)
class OrderWorkContext:
    """Typed input and Runtime-issued identifiers for a prepare-only order flow."""

    tenant_id: UUID
    order_ref: str
    principal: VerifiedRuntimePrincipal
    user_context_projection_digest: str
    employee_instance_id: UUID
    employee_version_id: UUID
    employee_version_digest: str
    assignment_id: UUID
    assignment_digest: str
    ontology_digest: str
    model_policy_digest: str
    knowledge_policy_digest: str
    memory_policy_digest: str
    capability_catalog_digest: str
    configuration_digest: str
    scopes: frozenset[str]
    budget: Decimal
    deadline: datetime
    host: str
    host_version: str
    connector_instance_id: UUID
    host_ttl: timedelta
    lease_ttl: timedelta
    business_session_id: UUID | None = None
    work_item_id: UUID | None = None
    run_id: UUID | None = None
    host_session_id: UUID | None = None
    lease: LeaseToken | None = None


class OrderRuntimeAdapter:
    """Consumer adapter that delegates every Runtime fact to RuntimeService."""

    def __init__(self, runtime: RuntimeService) -> None:
        if not isinstance(runtime, RuntimeService):
            raise TypeError("RuntimeService preparation API is required")
        self._runtime = runtime

    @staticmethod
    def _preparation_key(context: OrderWorkContext, order_ref: str) -> str:
        binding_digest = canonical_content_digest(
            "order-runtime-prepare",
            "1.0",
            {
                "tenant_id": str(context.tenant_id),
                "human_id": str(context.principal.human_id),
                "employee_id": str(context.principal.employee_id),
                "correlation_id": str(context.principal.correlation_id),
                "authorization_digest": context.principal.authorization_digest,
                "policy_watermark": context.principal.policy_watermark,
                "relationship_watermark": context.principal.relationship_watermark,
                "revocation_watermark": context.principal.revocation_watermark,
                "user_context_projection_digest": context.user_context_projection_digest,
                "order_ref": order_ref,
            },
        )
        return f"order-prepare:{binding_digest}"

    @staticmethod
    def _assert_runtime_graph(
        context: OrderWorkContext,
        session: BusinessSession,
        work_item: RuntimeWorkItemView,
        run: EmployeeRun,
        host_session: HostSession,
        lease: LeaseToken,
    ) -> None:
        tenant_id = str(context.tenant_id)
        if session.tenant_id != tenant_id:
            raise RuntimeError("Runtime BusinessSession graph does not match tenant")
        if (
            work_item.tenant_id != context.tenant_id
            or work_item.business_session_id != session.id
        ):
            raise RuntimeError("Runtime WorkItem graph does not match BusinessSession")
        if (
            run.tenant_id != tenant_id
            or run.business_session_id != session.id
            or run.work_item_id != work_item.id
            or run.human_id != str(context.principal.human_id)
            or run.employee_id != str(context.principal.employee_id)
        ):
            raise RuntimeError("Runtime EmployeeRun graph does not match principal")
        if (
            host_session.tenant_id != tenant_id
            or host_session.business_session_id != session.id
        ):
            raise RuntimeError("Runtime HostSession graph does not match BusinessSession")
        if lease.run_id != run.id or lease.host_session_id != host_session.id:
            raise RuntimeError("Runtime Lease graph does not match Run and HostSession")

    def prepare(self, context: OrderWorkContext) -> OrderWorkContext:
        """Create Runtime session/work/run/host/lease facts and revalidate the lease."""
        order_ref = context.order_ref.strip()
        if not order_ref:
            raise ValueError("order_ref must be non-empty")
        if context.tenant_id != context.principal.tenant_id:
            raise ValueError("order work tenant must match the Runtime principal")

        key = self._preparation_key(context, order_ref)
        session = cast(
            BusinessSession,
            self._runtime.create_business_session(
                session_key=key,
                user_context_projection_digest=context.user_context_projection_digest,
                idempotency_key=f"{key}:session",
                principal=context.principal,
            ),
        )
        work_item = cast(
            RuntimeWorkItemView,
            self._runtime.create_work_item(
                business_session_id=session.id,
                work_item_key=key,
                assigned_employee_instance_id=context.employee_instance_id,
                scopes=context.scopes,
                budget=context.budget,
                deadline=context.deadline,
                idempotency_key=f"{key}:work-item",
                principal=context.principal,
            ),
        )
        run = cast(
            EmployeeRun,
            self._runtime.create_run(
                run_key=key,
                business_session_id=session.id,
                work_item_id=work_item.id,
                employee_instance_id=context.employee_instance_id,
                employee_version_id=context.employee_version_id,
                employee_version_digest=context.employee_version_digest,
                assignment_id=context.assignment_id,
                assignment_digest=context.assignment_digest,
                ontology_digest=context.ontology_digest,
                model_policy_digest=context.model_policy_digest,
                knowledge_policy_digest=context.knowledge_policy_digest,
                memory_policy_digest=context.memory_policy_digest,
                capability_catalog_digest=context.capability_catalog_digest,
                configuration_digest=context.configuration_digest,
                scopes=context.scopes,
                budget=context.budget,
                deadline=context.deadline,
                idempotency_key=f"{key}:run",
                principal=context.principal,
            ),
        )
        host_session = cast(
            HostSession,
            self._runtime.open_host_session(
                business_session_id=session.id,
                host=context.host,
                host_version=context.host_version,
                connector_instance_id=context.connector_instance_id,
                ttl=context.host_ttl,
                idempotency_key=f"{key}:host-session",
                principal=context.principal,
            ),
        )
        try:
            lease = self._runtime.get_lease(run.id)
        except RuntimeResourceNotFound:
            lease = self._runtime.acquire_lease(
                run.id,
                host_session.id,
                run.lease_epoch,
                context.lease_ttl,
            )
        else:
            if lease.host_session_id != host_session.id:
                raise RuntimeError(
                    "Runtime replay lease belongs to a different HostSession"
                )
        self._assert_runtime_graph(context, session, work_item, run, host_session, lease)
        self._runtime.assert_current_lease(lease)
        return replace(
            context,
            order_ref=order_ref,
            business_session_id=session.id,
            work_item_id=work_item.id,
            run_id=run.id,
            host_session_id=host_session.id,
            lease=lease,
        )


__all__ = ["OrderRuntimeAdapter", "OrderWorkContext", "RuntimeWorkItemView"]
