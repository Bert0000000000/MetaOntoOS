"""Use-case facade over the single PostgreSQL Runtime ledger."""

from __future__ import annotations

from datetime import timedelta
from typing import Any, cast
from uuid import UUID

from mate_kernel.runtime.contracts import (
    AssemblyReceipt,
    DelegationRequest,
    DualSubject,
    EmployeeAssemblyPlan,
    EmployeeRun,
    EphemeralEmployeeInstance,
    HostCapabilityContract,
    LeaseToken,
    RunCheckpoint,
    RuntimeCommand,
    SubRun,
)

from mate_tech_orchestrator.employees.assembly import EmployeeAssemblyService
from mate_tech_orchestrator.repositories.sql_models import (
    WorkItemImpactReport,
    WorkItemRecord,
)
from mate_tech_orchestrator.repositories.sql_store import (
    RuntimeRepositoryAuthorityError,
    VerifiedRuntimePrincipal,
    require_verified_principal,
)

from .repository import RuntimeRepository


class RuntimeService:
    """Concrete RuntimeAuthority bound to one server-verified dual subject."""

    def __init__(
        self,
        repository: RuntimeRepository,
        *,
        principal: object,
        assembly: EmployeeAssemblyService | None = None,
    ) -> None:
        if not isinstance(repository, RuntimeRepository):
            raise TypeError("RuntimeService requires the PostgreSQL Runtime repository")
        self._repository = repository
        self._principal = require_verified_principal(principal)
        self._assembly = assembly

    def _owned_values(self, values: dict[str, object]) -> dict[str, Any]:
        supplied = values.pop("principal", self._principal)
        if supplied is not self._principal:
            raise RuntimeRepositoryAuthorityError(
                "RuntimeService operations use their bound verified principal"
            )
        values["principal"] = self._principal
        return cast(dict[str, Any], values)

    def _assert_contract(self, principal: DualSubject) -> None:
        if principal != self._principal.as_contract():
            raise RuntimeRepositoryAuthorityError(
                "RuntimeAuthority subject differs from its server-verified principal"
            )

    def create_business_session(self, **values: object) -> object:
        return self._repository.create_business_session(  # type: ignore[arg-type]
            **self._owned_values(values)
        )

    def create_work_item(self, **values: object) -> object:
        return self._repository.create_work_item(  # type: ignore[arg-type]
            **self._owned_values(values)
        )

    def update_work_item(self, **values: object) -> object:
        return self._repository.update_work_item(  # type: ignore[arg-type]
            **self._owned_values(values)
        )

    def get_work_item(
        self, work_item_id: UUID, principal: object | None = None
    ) -> object:
        """Read a re-authorized WorkItem through the bound Runtime authority."""

        if principal is not None:
            if isinstance(principal, VerifiedRuntimePrincipal):
                if principal is not self._principal:
                    raise RuntimeRepositoryAuthorityError(
                        "RuntimeAuthority subject differs from its server-verified principal"
                    )
            else:
                self._assert_contract(principal)  # type: ignore[arg-type]
        return self._repository.get_work_item(work_item_id, self._principal)

    def get_work_item_impact(
        self, work_item_id: UUID, principal: object | None = None
    ) -> WorkItemImpactReport:
        """Return the current, re-authorized WorkItem impact projection."""

        if principal is not None:
            if isinstance(principal, VerifiedRuntimePrincipal):
                if principal is not self._principal:
                    raise RuntimeRepositoryAuthorityError(
                        "RuntimeAuthority subject differs from its server-verified principal"
                    )
            else:
                self._assert_contract(principal)  # type: ignore[arg-type]
        return self._repository.get_work_item_impact(work_item_id, self._principal)

    def retire_work_item(self, **values: object) -> WorkItemRecord:
        """Apply a bounded WorkItem lifecycle command through the bound authority."""

        return self._repository.retire_work_item(  # type: ignore[arg-type]
            **self._owned_values(values)
        )

    def create_run(self, **values: object) -> object:
        return self._repository.create_run(  # type: ignore[arg-type]
            **self._owned_values(values)
        )

    def get_run(self, run_id: UUID, principal: DualSubject | None = None) -> EmployeeRun:
        """Read a re-authorized Run through the bound Runtime authority."""

        if principal is not None:
            self._assert_contract(principal)
        return self._repository.get_run(run_id, self._principal)

    def get_lease(
        self, run_id: UUID, principal: DualSubject | None = None
    ) -> LeaseToken:
        """Read the current lease through the bound Runtime authority."""

        if principal is not None:
            if isinstance(principal, VerifiedRuntimePrincipal):
                if principal is not self._principal:
                    raise RuntimeRepositoryAuthorityError(
                        "RuntimeAuthority subject differs from its server-verified principal"
                    )
            else:
                self._assert_contract(principal)
        return self._repository.get_lease(run_id, self._principal)

    def list_leases(
        self, run_id: UUID, principal: DualSubject | None = None
    ) -> tuple[LeaseToken, ...]:
        """Read immutable lease history through the bound Runtime authority."""

        if principal is not None:
            if isinstance(principal, VerifiedRuntimePrincipal):
                if principal is not self._principal:
                    raise RuntimeRepositoryAuthorityError(
                        "RuntimeAuthority subject differs from its server-verified principal"
                    )
            else:
                self._assert_contract(principal)
        return self._repository.list_leases(run_id, self._principal)

    def get_checkpoint(
        self, run_id: UUID, sequence: int, principal: object
    ) -> RunCheckpoint:
        """Read one immutable checkpoint through the bound Runtime authority."""

        if isinstance(principal, VerifiedRuntimePrincipal):
            if principal is not self._principal:
                raise RuntimeRepositoryAuthorityError(
                    "RuntimeAuthority subject differs from its server-verified principal"
                )
        else:
            self._assert_contract(principal)  # type: ignore[arg-type]
        return self._repository.get_checkpoint(run_id, sequence, self._principal)

    def list_checkpoints(
        self, run_id: UUID, principal: object
    ) -> tuple[RunCheckpoint, ...]:
        """List immutable checkpoint references through the bound authority."""

        if isinstance(principal, VerifiedRuntimePrincipal):
            if principal is not self._principal:
                raise RuntimeRepositoryAuthorityError(
                    "RuntimeAuthority subject differs from its server-verified principal"
                )
        else:
            self._assert_contract(principal)  # type: ignore[arg-type]
        return self._repository.list_checkpoints(run_id, self._principal)

    def get_subrun(self, run_id: UUID, subrun_id: UUID, principal: object) -> SubRun:
        """Read one immutable SubRun through the bound Runtime authority."""

        if isinstance(principal, VerifiedRuntimePrincipal):
            if principal is not self._principal:
                raise RuntimeRepositoryAuthorityError(
                    "RuntimeAuthority subject differs from its server-verified principal"
                )
        else:
            self._assert_contract(principal)  # type: ignore[arg-type]
        return self._repository.get_subrun(run_id, subrun_id, self._principal)

    def list_subruns(self, run_id: UUID, principal: object) -> tuple[SubRun, ...]:
        """List immutable SubRuns through the bound Runtime authority."""

        if isinstance(principal, VerifiedRuntimePrincipal):
            if principal is not self._principal:
                raise RuntimeRepositoryAuthorityError(
                    "RuntimeAuthority subject differs from its server-verified principal"
                )
        else:
            self._assert_contract(principal)  # type: ignore[arg-type]
        return self._repository.list_subruns(run_id, self._principal)

    def get_runtime_command(
        self,
        run_id: UUID,
        idempotency_key: str,
        principal: object,
    ) -> object:
        """Read an immutable command through the same bound dual subject."""

        if isinstance(principal, VerifiedRuntimePrincipal):
            if principal is not self._principal:
                raise RuntimeRepositoryAuthorityError(
                    "RuntimeAuthority subject differs from its server-verified principal"
                )
        else:
            self._assert_contract(principal)  # type: ignore[arg-type]
        return self._repository.get_runtime_command(
            run_id, idempotency_key, self._principal
        )

    def list_dead_letter_queue(
        self, *, principal: object, limit: int = 100
    ) -> tuple[object, ...]:
        """Read redacted DLQ facts through the bound Runtime authority."""

        if isinstance(principal, VerifiedRuntimePrincipal):
            if principal is not self._principal:
                raise RuntimeRepositoryAuthorityError(
                    "RuntimeAuthority subject differs from its server-verified principal"
                )
        else:
            self._assert_contract(principal)  # type: ignore[arg-type]
        return self._repository.list_dead_letter_queue(
            principal=self._principal, limit=limit
        )

    def open_host_session(self, **values: object) -> object:
        return self._repository.open_host_session(  # type: ignore[arg-type]
            **self._owned_values(values)
        )

    def revoke_host_session(self, **values: object) -> object:
        return self._repository.revoke_host_session(  # type: ignore[arg-type]
            **self._owned_values(values)
        )

    def transition_run(
        self,
        run_id: UUID,
        expected_state_version: int,
        command: RuntimeCommand,
        principal: object,
    ) -> EmployeeRun:
        if isinstance(principal, VerifiedRuntimePrincipal):
            if principal is not self._principal:
                raise RuntimeRepositoryAuthorityError(
                    "RuntimeAuthority subject differs from its server-verified principal"
                )
        else:
            self._assert_contract(principal)  # type: ignore[arg-type]
        return self._repository.transition_run(
            run_id, expected_state_version, command, self._principal
        )

    def acquire_lease(
        self,
        run_id: UUID,
        host_session_id: UUID,
        expected_epoch: int,
        ttl: timedelta,
    ) -> LeaseToken:
        return self._repository.acquire_lease(
            run_id, host_session_id, expected_epoch, ttl, self._principal
        )

    def assert_current_lease(self, token: LeaseToken) -> None:
        self._repository.assert_current_lease(token, self._principal)

    def create_subrun(
        self,
        parent: EmployeeRun,
        request: DelegationRequest,
        principal: DualSubject,
    ) -> SubRun:
        self._assert_contract(principal)
        return self._repository.create_subrun(parent, request, self._principal)

    def assemble_employee(
        self,
        plan: EmployeeAssemblyPlan,
        run: EmployeeRun,
        principal: DualSubject,
    ) -> tuple[EphemeralEmployeeInstance, AssemblyReceipt]:
        self._assert_contract(principal)
        if self._assembly is None:
            raise RuntimeError("RuntimeService assembly authority is not configured")
        return self._assembly.assemble(
            plan_id=plan.id,
            run_id=run.id,
            idempotency_key=f"authority:{run.id}:{plan.id}",
            principal=self._principal,
        )

    def put_checkpoint(
        self,
        checkpoint: RunCheckpoint,
        *,
        lease: LeaseToken,
        idempotency_key: str,
    ) -> RunCheckpoint:
        return self._repository.put_checkpoint(
            checkpoint,
            lease=lease,
            idempotency_key=idempotency_key,
            principal=self._principal,
        )

    def put_host_capability_contract(
        self,
        contract: HostCapabilityContract,
        *,
        host_session_id: UUID,
        contract_digest: str,
        idempotency_key: str,
    ) -> str:
        return self._repository.put_host_capability_contract(
            contract,
            host_session_id=host_session_id,
            contract_digest=contract_digest,
            idempotency_key=idempotency_key,
            principal=self._principal,
        )


__all__ = ["RuntimeService"]
