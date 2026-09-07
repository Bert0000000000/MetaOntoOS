"""Runtime-owned, tenant-bound projection read boundary.

The projection service deliberately has no cache or mutable store.  A source
adapter must read the current Runtime/Control Plane authorities and perform
its own watermark fencing before returning a projection.
"""

from __future__ import annotations

from collections.abc import Sequence
from typing import Protocol
from uuid import UUID

from mate_kernel.runtime.contracts import (
    CapabilityAvailabilityProjection,
    EmployeeProjection,
    HostRuntimeProjection,
)

from mate_tech_orchestrator.repositories.sql_store import (
    VerifiedRuntimePrincipal,
    require_verified_principal,
)


class ProjectionError(RuntimeError):
    """Base class for fail-closed projection read failures."""

    code = "PROJECTION_UNAVAILABLE"


class ProjectionStale(ProjectionError):
    """The projection was issued against an older authorization watermark."""

    code = "PROJECTION_STALE"


class ProjectionNotFound(ProjectionError):
    """The requested projection is absent or not visible to this tenant."""

    code = "PROJECTION_NOT_FOUND"


class ProjectionSource(Protocol):
    """Authoritative adapter implemented by the Runtime/Control Plane owners."""

    def get_host_runtime_projection(
        self, host_session_id: UUID, principal: VerifiedRuntimePrincipal
    ) -> HostRuntimeProjection: ...

    def get_run_availability(
        self, run_id: UUID, principal: VerifiedRuntimePrincipal
    ) -> Sequence[CapabilityAvailabilityProjection]: ...

    def list_employee_projections(
        self, principal: VerifiedRuntimePrincipal
    ) -> Sequence[EmployeeProjection]: ...


def _assert_projection_subject(
    projection: HostRuntimeProjection, principal: VerifiedRuntimePrincipal
) -> None:
    context = projection.user_context
    if context.tenant_id != str(principal.tenant_id):
        raise ProjectionNotFound("projection is not visible to this tenant")
    if context.human_id != str(principal.human_id):
        raise ProjectionNotFound("projection is not visible to this subject")
    if projection.employee_projection.tenant_id != str(principal.tenant_id):
        raise ProjectionNotFound("employee projection is not visible to this tenant")
    if projection.employee_projection.employee_id != str(principal.employee_id):
        raise ProjectionNotFound("employee projection is not bound to this subject")
    if projection.capability_catalog.tenant_id != str(principal.tenant_id):
        raise ProjectionNotFound("capability catalog is not visible to this tenant")


class ProjectionService:
    """Read-only facade over authoritative projection providers."""

    def __init__(self, source: ProjectionSource) -> None:
        if not hasattr(source, "get_host_runtime_projection"):
            raise TypeError("projection source must provide Runtime projection reads")
        self._source = source

    def get_host_runtime_projection(
        self, host_session_id: UUID, principal: object
    ) -> HostRuntimeProjection:
        actor = require_verified_principal(principal)
        projection = self._source.get_host_runtime_projection(host_session_id, actor)
        if not isinstance(projection, HostRuntimeProjection):
            raise ProjectionError("projection source returned an invalid contract")
        _assert_projection_subject(projection, actor)
        return projection

    def get_run_availability(
        self, run_id: UUID, principal: object
    ) -> tuple[CapabilityAvailabilityProjection, ...]:
        actor = require_verified_principal(principal)
        values = tuple(self._source.get_run_availability(run_id, actor))
        if not values or any(
            not isinstance(value, CapabilityAvailabilityProjection) for value in values
        ):
            raise ProjectionNotFound("run availability is not visible")
        return values

    def list_employee_projections(
        self, principal: object
    ) -> tuple[EmployeeProjection, ...]:
        actor = require_verified_principal(principal)
        values = tuple(self._source.list_employee_projections(actor))
        if any(
            value.tenant_id != str(actor.tenant_id) for value in values
        ):
            raise ProjectionNotFound("employee projection is not visible")
        return values


__all__ = [
    "ProjectionError",
    "ProjectionNotFound",
    "ProjectionService",
    "ProjectionSource",
    "ProjectionStale",
]
