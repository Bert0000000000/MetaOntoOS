"""Runtime-owned delegation boundary for authority-narrowed SubRuns."""

from __future__ import annotations

from typing import Protocol
from uuid import UUID

from mate_kernel.runtime.contracts import DelegationRequest, EmployeeRun, SubRun

from mate_tech_orchestrator.repositories.sql_store import require_verified_principal


class DelegationRuntime(Protocol):
    def get_run(self, run_id: UUID, principal: object) -> EmployeeRun: ...

    def create_subrun(
        self,
        parent: EmployeeRun,
        request: DelegationRequest,
        principal: object,
    ) -> SubRun: ...


class DelegationService:
    """Validate and persist delegation through the sole Runtime authority."""

    def __init__(self, runtime: DelegationRuntime) -> None:
        self._runtime = runtime

    def create_subrun(
        self,
        *,
        run_id: UUID,
        request: DelegationRequest,
        principal: object,
    ) -> SubRun:
        actor = require_verified_principal(principal)
        parent = self._runtime.get_run(run_id, actor)
        # The repository repeats the dual-subject and lease/epoch fencing in its
        # transaction.  This check keeps an accidentally mismatched adapter
        # from leaking a cross-tenant result before that transaction runs.
        if (
            parent.tenant_id != str(actor.tenant_id)
            or parent.human_id != str(actor.human_id)
            or parent.employee_id != str(actor.employee_id)
        ):
            raise PermissionError("delegation authority does not own the parent Run")
        return self._runtime.create_subrun(parent, request, actor)


__all__ = ["DelegationRuntime", "DelegationService"]
