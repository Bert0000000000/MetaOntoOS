"""Runtime-owned, tenant-bound projection read boundary.

The projection service deliberately has no cache or mutable store.  A source
adapter must read the current Runtime/Control Plane authorities and perform
its own watermark fencing before returning a projection.
"""

from __future__ import annotations

from collections.abc import Mapping, Sequence
from datetime import UTC, datetime
from typing import Any, Protocol
from uuid import UUID

import sqlalchemy as sa
from mate_kernel.runtime.contracts import (
    CapabilityAvailabilityProjection,
    CapabilityCatalog,
    EmployeeProjection,
    HostRuntimeProjection,
)
from mate_platform.employee_control.projection_owner import (
    ControlPlaneProjectionOwnerUnavailable,
)

from mate_tech_orchestrator.repositories.sql_store import (
    PostgreSQLAuthorityStore,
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


class ProjectionAuthorityUnavailable(ProjectionError):
    """The required Runtime or Control Plane owner could not be read."""

    code = "PROJECTION_AUTHORITY_UNAVAILABLE"


class ControlPlaneProjectionReader(Protocol):
    """Explicit Control Plane owner port used by the Runtime source.

    Runtime's database role intentionally cannot read Control Plane authority
    tables directly.  A deployment must provide this owner adapter (normally
    a signed Control Plane RPC or a SECURITY DEFINER owner function); this
    source never fabricates a projection when the adapter is absent.
    """

    def get_user_context(
        self, *, row: Mapping[str, object], principal: VerifiedRuntimePrincipal
    ) -> object: ...

    def get_capability_catalog(
        self, *, row: Mapping[str, object], principal: VerifiedRuntimePrincipal
    ) -> object: ...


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
        if any(value.tenant_id != str(actor.tenant_id) for value in values):
            raise ProjectionNotFound("employee projection is not visible")
        return values


_HOST_PROJECTION_SQL = sa.text(
    """
    SELECT
      host.id AS host_session_id,
      host.tenant_id,
      host.human_subject_id,
      host.employee_subject_id,
      host.host,
      host.host_version,
      host.state AS host_state,
      host.authorization_digest AS host_authorization_digest,
      host.policy_watermark AS host_policy_watermark,
      host.relationship_watermark AS host_relationship_watermark,
      host.revocation_watermark AS host_revocation_watermark,
      host.expires_at AS host_expires_at,
      run.id AS run_id,
      run.employee_version_digest,
      run.capability_catalog_digest AS run_capability_catalog_digest,
      instance.employee_id,
      instance.state AS employee_instance_state,
      version.package_digest,
      version.model_policy_digest,
      version.knowledge_policy_digest,
      version.capability_catalog_digest AS version_capability_catalog_digest,
      assignment.id AS assignment_id,
      assignment.digest AS assignment_digest,
      assignment.user_context_projection_digest,
      assignment.projection_expires_at,
      assignment.authorization_digest AS assignment_authorization_digest,
      assignment.policy_watermark AS assignment_policy_watermark,
      assignment.relationship_watermark AS assignment_relationship_watermark,
      assignment.revocation_watermark AS assignment_revocation_watermark,
      assignment.state AS assignment_state,
      assignment.expires_at AS assignment_expires_at,
      binding.expires_at AS policy_binding_expires_at,
      contract.capabilities AS host_capabilities,
      contract.digest AS host_contract_digest,
      contract.revoked_at AS host_contract_revoked_at
    FROM public.host_sessions AS host
    JOIN public.business_sessions AS business
      ON business.tenant_id = host.tenant_id
     AND business.id = host.business_session_id
    JOIN public.employee_runs AS run
      ON run.tenant_id = host.tenant_id
     AND run.business_session_id = host.business_session_id
     AND run.human_subject_id = host.human_subject_id
     AND run.employee_subject_id = host.employee_subject_id
    JOIN public.employee_instances AS instance
      ON instance.tenant_id = run.tenant_id
     AND instance.id = run.employee_instance_id
     AND instance.employee_subject_id = run.employee_subject_id
    JOIN public.employee_versions AS version
      ON version.tenant_id = run.tenant_id
     AND version.id = instance.employee_version_id
     AND version.digest = instance.employee_version_digest
     AND version.digest = run.employee_version_digest
    JOIN public.employee_assignments AS assignment
      ON assignment.tenant_id = run.tenant_id
     AND assignment.id = run.assignment_id
     AND assignment.digest = run.assignment_digest
     AND assignment.employee_instance_id = instance.id
     AND assignment.human_subject_id = run.human_subject_id
    JOIN public.employee_policy_bindings AS binding
      ON binding.tenant_id = assignment.tenant_id
     AND binding.employee_instance_id = assignment.employee_instance_id
     AND binding.assignment_id = assignment.id
     AND binding.assignment_digest = assignment.digest
    JOIN LATERAL (
      SELECT c.capabilities, c.digest, c.revoked_at
      FROM public.host_capability_contracts AS c
      WHERE c.tenant_id = host.tenant_id
        AND c.host_session_id = host.id
        AND c.revoked_at IS NULL
      ORDER BY c.captured_at DESC, c.created_at DESC
      LIMIT 1
    ) AS contract ON true
    WHERE host.tenant_id = :tenant_id
      AND host.id = :host_session_id
      AND host.human_subject_id = :human_id
      AND host.employee_subject_id = :employee_id
      AND host.authorization_digest = :authorization_digest
      AND host.policy_watermark = :policy_watermark
      AND host.relationship_watermark = :relationship_watermark
      AND host.revocation_watermark = :revocation_watermark
      AND run.authorization_digest = :authorization_digest
      AND run.policy_watermark = :policy_watermark
      AND run.relationship_watermark = :relationship_watermark
      AND run.revocation_watermark = :revocation_watermark
      AND assignment.authorization_digest = :authorization_digest
      AND assignment.policy_watermark = :policy_watermark
      AND assignment.relationship_watermark = :relationship_watermark
      AND assignment.revocation_watermark = :revocation_watermark
      AND host.state = 'ACTIVE'
      AND business.state = 'OPEN'
      AND run.state NOT IN ('SUCCEEDED', 'CANCELLED')
      AND instance.state = 'ACTIVE'
      AND assignment.state = 'ACTIVE'
      AND binding.state = 'ACTIVE'
      AND host.expires_at > CURRENT_TIMESTAMP
      AND assignment.projection_expires_at > CURRENT_TIMESTAMP
      AND (assignment.expires_at IS NULL OR assignment.expires_at > CURRENT_TIMESTAMP)
      AND binding.expires_at > CURRENT_TIMESTAMP
    LIMIT 1
    """
)

# Collection reads use the identical Runtime joins and fencing predicates as
# detail reads.  Only the host-id predicate and detail LIMIT are removed; the
# query still remains tenant/dual-subject/watermark scoped and therefore never
# becomes an unconstrained employee-table scan.
_EMPLOYEE_PROJECTIONS_SQL = sa.text(
    _HOST_PROJECTION_SQL.text.replace(
        "      AND host.id = :host_session_id\n", ""
    ).replace("    LIMIT 1\n", "")
)

_RUN_AVAILABILITY_SQL = sa.text(
    """
    SELECT DISTINCT ON (run.id)
      run.id AS run_id,
      run.tenant_id,
      run.human_subject_id,
      run.employee_subject_id,
      run.authorization_digest,
      run.policy_watermark,
      run.relationship_watermark,
      run.revocation_watermark,
      contract.capabilities AS host_capabilities,
      contract.digest AS host_contract_digest
    FROM public.employee_runs AS run
    JOIN public.host_sessions AS host
      ON host.tenant_id = run.tenant_id
     AND host.business_session_id = run.business_session_id
     AND host.human_subject_id = run.human_subject_id
     AND host.employee_subject_id = run.employee_subject_id
     AND host.state = 'ACTIVE'
     AND host.expires_at > CURRENT_TIMESTAMP
    JOIN public.host_capability_contracts AS contract
      ON contract.tenant_id = host.tenant_id
     AND contract.host_session_id = host.id
     AND contract.revoked_at IS NULL
    WHERE run.tenant_id = :tenant_id
      AND run.id = :run_id
      AND run.human_subject_id = :human_id
      AND run.employee_subject_id = :employee_id
      AND run.authorization_digest = :authorization_digest
      AND run.policy_watermark = :policy_watermark
      AND run.relationship_watermark = :relationship_watermark
      AND run.revocation_watermark = :revocation_watermark
    ORDER BY run.id, contract.captured_at DESC
    """
)


def _mapping(result: Any) -> Mapping[str, object] | None:
    row = result.mappings().one_or_none()
    return row if isinstance(row, Mapping) else None


def _all_mappings(result: Any) -> tuple[Mapping[str, object], ...]:
    rows = result.mappings().all()
    return tuple(row for row in rows if isinstance(row, Mapping))


def _required(row: Mapping[str, object], key: str) -> object:
    value = row.get(key)
    if value is None:
        raise ProjectionAuthorityUnavailable(
            f"authoritative projection field {key} is missing"
        )
    return value


def _uuid(row: Mapping[str, object], key: str):
    from uuid import UUID

    value = _required(row, key)
    try:
        return value if isinstance(value, UUID) else UUID(str(value))
    except (TypeError, ValueError) as error:
        raise ProjectionAuthorityUnavailable(
            f"authoritative projection field {key} is invalid"
        ) from error


def _text(row: Mapping[str, object], key: str) -> str:
    value = _required(row, key)
    if not isinstance(value, str) or not value.strip():
        raise ProjectionAuthorityUnavailable(
            f"authoritative projection field {key} is invalid"
        )
    return value


def _future_expiry(row: Mapping[str, object], key: str) -> datetime:
    value = _required(row, key)
    if not isinstance(value, datetime) or value.tzinfo is None:
        raise ProjectionAuthorityUnavailable(
            f"authoritative projection field {key} is invalid"
        )
    expiry = value.astimezone(UTC)
    if expiry <= datetime.now(UTC):
        raise ProjectionStale(f"authoritative projection field {key} has expired")
    return expiry


def _source_watermark(row: Mapping[str, object]) -> str:
    policy_key = (
        "policy_watermark"
        if row.get("policy_watermark") is not None
        else "host_policy_watermark"
    )
    relationship_key = (
        "relationship_watermark"
        if row.get("relationship_watermark") is not None
        else "host_relationship_watermark"
    )
    revocation_key = (
        "revocation_watermark"
        if row.get("revocation_watermark") is not None
        else "host_revocation_watermark"
    )
    return ":".join(
        (
            _text(row, "host_contract_digest"),
            _text(row, policy_key),
            _text(row, relationship_key),
            _text(row, revocation_key),
        )
    )


class PostgresProjectionSource:
    """Read current Runtime facts and compose an owner-issued projection.

    This adapter has no cache, DML, or in-memory fallback.  Runtime facts are
    selected through tenant/dual-subject/watermark predicates under the
    PostgreSQL Runtime authority.  Control Plane payloads are obtained only
    through the explicitly injected owner adapter because the Runtime role is
    forbidden from selecting Control Plane tables.
    """

    def __init__(
        self, session: object, control_plane_reader: object | None = None
    ) -> None:
        if not hasattr(session, "execute") or not hasattr(session, "exec_driver_sql"):
            raise TypeError("PostgresProjectionSource requires a PostgreSQL session")
        if not hasattr(control_plane_reader, "get_user_context") or not hasattr(
            control_plane_reader, "get_capability_catalog"
        ):
            raise TypeError("Control Plane projection reader is required")
        self._store = PostgreSQLAuthorityStore(session)  # type: ignore[arg-type]
        self._reader = control_plane_reader

    @staticmethod
    def _parameters(
        principal: VerifiedRuntimePrincipal, **extra: object
    ) -> dict[str, object]:
        return {
            "tenant_id": principal.tenant_id,
            "human_id": principal.human_id,
            "employee_id": principal.employee_id,
            "authorization_digest": principal.authorization_digest,
            "policy_watermark": principal.policy_watermark,
            "relationship_watermark": principal.relationship_watermark,
            "revocation_watermark": principal.revocation_watermark,
            **extra,
        }

    @staticmethod
    def _assert_row(
        row: Mapping[str, object], principal: VerifiedRuntimePrincipal
    ) -> None:
        for key, expected in (
            ("tenant_id", principal.tenant_id),
            ("human_subject_id", principal.human_id),
            ("employee_subject_id", principal.employee_id),
        ):
            if _uuid(row, key) != expected:
                raise ProjectionNotFound("projection is not visible to this subject")
        for key, expected in (
            ("host_authorization_digest", principal.authorization_digest),
            ("host_policy_watermark", principal.policy_watermark),
            ("host_relationship_watermark", principal.relationship_watermark),
            ("host_revocation_watermark", principal.revocation_watermark),
            ("assignment_authorization_digest", principal.authorization_digest),
            ("assignment_policy_watermark", principal.policy_watermark),
            ("assignment_relationship_watermark", principal.relationship_watermark),
            ("assignment_revocation_watermark", principal.revocation_watermark),
        ):
            if _text(row, key) != expected:
                raise ProjectionStale("projection authorization watermark is stale")

    def _fetch_host(
        self, host_session_id: Any, actor: VerifiedRuntimePrincipal
    ) -> Mapping[str, object]:
        with self._store.transaction(actor):
            row = _mapping(
                self._store.session.execute(
                    _HOST_PROJECTION_SQL,
                    self._parameters(actor, host_session_id=host_session_id),
                )
            )
        if row is None:
            raise ProjectionNotFound("host Runtime projection is not visible")
        self._assert_row(row, actor)
        return row

    def _employee(
        self,
        row: Mapping[str, object],
        actor: VerifiedRuntimePrincipal,
        catalog: CapabilityCatalog | None = None,
    ) -> EmployeeProjection:
        if catalog is None:
            try:
                catalog = self._reader.get_capability_catalog(row=row, principal=actor)
            except ControlPlaneProjectionOwnerUnavailable as error:
                raise ProjectionAuthorityUnavailable(str(error)) from error
        if not isinstance(catalog, CapabilityCatalog):
            raise ProjectionAuthorityUnavailable(
                "Control Plane returned an invalid CapabilityCatalog"
            )
        audience = _text(row, "host")
        if catalog.tenant_id != str(actor.tenant_id) or catalog.audience != audience:
            raise ProjectionNotFound(
                "capability catalog is not bound to this tenant or host"
            )
        if catalog.employee_version_digest != _text(row, "employee_version_digest"):
            raise ProjectionStale(
                "capability catalog is not bound to the current employee version"
            )
        expiry = min(
            _future_expiry(row, "host_expires_at"),
            _future_expiry(row, "projection_expires_at"),
            _future_expiry(row, "policy_binding_expires_at"),
        )
        assignment_expiry = row.get("assignment_expires_at")
        if isinstance(assignment_expiry, datetime):
            expiry = min(expiry, _future_expiry(row, "assignment_expires_at"))
        if catalog.expires_at <= datetime.now(UTC):
            raise ProjectionStale("capability catalog has expired")
        return EmployeeProjection.issue(
            tenant_id=str(actor.tenant_id),
            employee_id=_text(row, "employee_id"),
            employee_version_digest=_text(row, "employee_version_digest"),
            package_digest=_text(row, "package_digest"),
            policy_digest=_text(row, "model_policy_digest"),
            knowledge_scope_digest=_text(row, "knowledge_policy_digest"),
            allowed_catalog_ids=(catalog.catalog_id,),
            audience=audience,  # type: ignore[arg-type]
            expires_at=min(expiry, catalog.expires_at),
        )

    @staticmethod
    def _availability(
        row: Mapping[str, object],
    ) -> tuple[CapabilityAvailabilityProjection, ...]:
        capabilities = row.get("host_capabilities")
        if not isinstance(capabilities, Mapping) or not capabilities:
            raise ProjectionAuthorityUnavailable(
                "host capability contract has no capabilities"
            )
        source_watermark = _source_watermark(row)
        values: list[CapabilityAvailabilityProjection] = []
        for capability_id, support in sorted(
            capabilities.items(), key=lambda item: str(item[0])
        ):
            status = {
                "SUPPORTED": "AVAILABLE",
                "NOT_SUPPORTED": "UNAVAILABLE",
                "NOT_IN_RUNTIME": "UNAVAILABLE",
            }.get(str(support))
            if status is None:
                raise ProjectionAuthorityUnavailable(
                    "host capability contract has an invalid support state"
                )
            values.append(
                CapabilityAvailabilityProjection.issue(
                    status=status,  # type: ignore[arg-type]
                    capability_id=str(capability_id),
                    message="能力可用" if status == "AVAILABLE" else "能力当前不可用",
                    next_step="继续执行"
                    if status == "AVAILABLE"
                    else "等待能力恢复后重试",
                    source_watermark=source_watermark,
                )
            )
        return tuple(values)

    def get_host_runtime_projection(
        self, host_session_id: Any, principal: VerifiedRuntimePrincipal
    ) -> HostRuntimeProjection:
        actor = require_verified_principal(principal)
        row = self._fetch_host(host_session_id, actor)
        try:
            user_context = self._reader.get_user_context(row=row, principal=actor)
            catalog = self._reader.get_capability_catalog(row=row, principal=actor)
        except ControlPlaneProjectionOwnerUnavailable as error:
            raise ProjectionAuthorityUnavailable(str(error)) from error
        from mate_kernel.control_plane.contracts import BoundUserContextProjection

        if not isinstance(user_context, BoundUserContextProjection):
            raise ProjectionAuthorityUnavailable(
                "Control Plane returned an invalid UserContextProjection"
            )
        if user_context.tenant_id != str(
            actor.tenant_id
        ) or user_context.human_id != str(actor.human_id):
            raise ProjectionNotFound("user context is not bound to this subject")
        if user_context.audience != _text(row, "host"):
            raise ProjectionNotFound("user context is not bound to this host")
        if (
            user_context.policy_watermark != actor.policy_watermark
            or user_context.relationship_watermark != actor.relationship_watermark
            or user_context.revocation_watermark != actor.revocation_watermark
        ):
            raise ProjectionStale("user context authorization watermark is stale")
        if user_context.expires_at <= datetime.now(UTC):
            raise ProjectionStale("user context projection has expired")
        if not isinstance(catalog, CapabilityCatalog):
            raise ProjectionAuthorityUnavailable(
                "Control Plane returned an invalid CapabilityCatalog"
            )
        employee = self._employee(row, actor, catalog)
        return HostRuntimeProjection(
            user_context=user_context,
            employee_projection=employee,
            capability_catalog=catalog,
            availability=self._availability(row),
        )

    def get_run_availability(
        self, run_id: Any, principal: VerifiedRuntimePrincipal
    ) -> tuple[CapabilityAvailabilityProjection, ...]:
        actor = require_verified_principal(principal)
        with self._store.transaction(actor):
            row = _mapping(
                self._store.session.execute(
                    _RUN_AVAILABILITY_SQL,
                    self._parameters(actor, run_id=run_id),
                )
            )
        if row is None:
            raise ProjectionNotFound("run availability is not visible")
        for key, expected in (
            ("tenant_id", actor.tenant_id),
            ("human_subject_id", actor.human_id),
            ("employee_subject_id", actor.employee_id),
        ):
            if _uuid(row, key) != expected:
                raise ProjectionNotFound("run availability is not visible")
        return self._availability(row)

    def list_employee_projections(
        self, principal: VerifiedRuntimePrincipal
    ) -> tuple[EmployeeProjection, ...]:
        actor = require_verified_principal(principal)
        # Collection reads are intentionally derived from the same current
        # HostSession authority as detail reads; there is no unconstrained
        # employee-table scan or cross-tenant fallback.
        with self._store.transaction(actor):
            result = self._store.session.execute(
                _EMPLOYEE_PROJECTIONS_SQL,
                self._parameters(actor),
            )
            rows = _all_mappings(result)
        if not rows:
            raise ProjectionNotFound("employee projections are not visible")
        return tuple(self._employee(row, actor) for row in rows)


__all__ = [
    "ControlPlaneProjectionReader",
    "PostgresProjectionSource",
    "ProjectionAuthorityUnavailable",
    "ProjectionError",
    "ProjectionNotFound",
    "ProjectionService",
    "ProjectionSource",
    "ProjectionStale",
]
