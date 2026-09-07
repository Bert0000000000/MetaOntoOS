"""Read-only Control Plane owner boundary for host-visible projections.

The Runtime process must never select Control Plane authority tables through its
own connection.  This adapter is constructed with a separate owner-role
connection and reads only the append-only projection snapshot table.  Payloads
are validated as the canonical kernel contracts before they cross the boundary.
"""

from __future__ import annotations

from collections.abc import Mapping
from datetime import UTC, datetime
from typing import TYPE_CHECKING, Any
from uuid import UUID

import sqlalchemy as sa
from mate_kernel.control_plane.contracts import BoundUserContextProjection
from mate_kernel.runtime.contracts import CapabilityCatalog

if TYPE_CHECKING:
    from mate_tech_orchestrator.repositories.sql_store import VerifiedRuntimePrincipal


class ControlPlaneProjectionOwnerUnavailable(RuntimeError):
    """The Control Plane projection owner could not supply a valid snapshot."""


_USER_CONTEXT_SQL = sa.text(
    """
    SELECT tenant_id, human_subject_id, employee_subject_id, host_session_id,
           audience, projection_kind, projection_digest, payload,
           employee_version_digest, expires_at
    FROM public.control_plane_projection_snapshots
    WHERE tenant_id = :tenant_id
      AND human_subject_id = :human_subject_id
      AND employee_subject_id = :employee_subject_id
      AND host_session_id = :host_session_id
      AND audience = :audience
      AND projection_kind = 'USER_CONTEXT'
      AND expires_at > CURRENT_TIMESTAMP
    ORDER BY issued_at DESC, snapshot_id DESC
    LIMIT 1
    """
)

_CAPABILITY_CATALOG_SQL = sa.text(
    """
    SELECT tenant_id, human_subject_id, employee_subject_id, host_session_id,
           audience, projection_kind, projection_digest, payload,
           employee_version_digest, expires_at
    FROM public.control_plane_projection_snapshots
    WHERE tenant_id = :tenant_id
      AND human_subject_id = :human_subject_id
      AND employee_subject_id = :employee_subject_id
      AND host_session_id = :host_session_id
      AND audience = :audience
      AND projection_kind = 'CAPABILITY_CATALOG'
      AND employee_version_digest = :employee_version_digest
      AND expires_at > CURRENT_TIMESTAMP
    ORDER BY issued_at DESC, snapshot_id DESC
    LIMIT 1
    """
)
_PROJECTION_OWNER_ROLE = "metaplatform_control_plane_projection_owner"


def _row_value(row: Mapping[str, object], key: str) -> object:
    value = row.get(key)
    if value is None:
        raise ControlPlaneProjectionOwnerUnavailable(
            f"owner snapshot field {key} is missing"
        )
    return value


def _uuid(row: Mapping[str, object], key: str) -> UUID:
    value = _row_value(row, key)
    try:
        return value if isinstance(value, UUID) else UUID(str(value))
    except (TypeError, ValueError) as error:
        raise ControlPlaneProjectionOwnerUnavailable(
            f"owner snapshot field {key} is invalid"
        ) from error


def _text(row: Mapping[str, object], key: str) -> str:
    value = _row_value(row, key)
    if not isinstance(value, str) or not value.strip():
        raise ControlPlaneProjectionOwnerUnavailable(
            f"owner snapshot field {key} is invalid"
        )
    return value


def _payload(row: Mapping[str, object]) -> dict[str, Any]:
    value = _row_value(row, "payload")
    if not isinstance(value, Mapping):
        raise ControlPlaneProjectionOwnerUnavailable(
            "owner snapshot payload is not an object"
        )
    return dict(value)


class PostgresControlPlaneProjectionReader:
    """Read current owner-issued projection snapshots over a dedicated connection."""

    def __init__(self, owner_connection: object) -> None:
        # Requiring the driver-level operation prevents accidentally injecting
        # a lightweight Runtime-only fake/session.  The deployment factory is
        # responsible for opening this connection under the projection-owner
        # role, separately from Runtime's ledger connection.
        self._engine = None
        if hasattr(owner_connection, "begin") and hasattr(owner_connection, "connect"):
            self._engine = owner_connection
            self._connection = None
        elif hasattr(owner_connection, "execute") and hasattr(
            owner_connection, "exec_driver_sql"
        ):
            self._connection = owner_connection
        else:
            raise TypeError("a PostgreSQL Control Plane owner connection is required")

    @staticmethod
    def _set_context(connection: object, principal: VerifiedRuntimePrincipal) -> None:
        # The login credential is a disposable/deployment-managed member of
        # the NOLOGIN owner role.  SET LOCAL keeps the role switch transaction
        # scoped and prevents a pooled connection from retaining authority.
        connection.exec_driver_sql(f"SET LOCAL ROLE {_PROJECTION_OWNER_ROLE}")
        connection.exec_driver_sql(
            "SELECT set_config('app.tenant_id', %s, true), "
            "set_config('app.principal_id', %s, true), "
            "set_config('app.correlation_id', %s, true)",
            (
                str(principal.tenant_id),
                str(principal.human_id),
                str(principal.correlation_id),
            ),
        )

    @staticmethod
    def _parameters(
        row: Mapping[str, object], principal: VerifiedRuntimePrincipal
    ) -> dict[str, object]:
        return {
            "tenant_id": principal.tenant_id,
            "human_subject_id": principal.human_id,
            "employee_subject_id": principal.employee_id,
            "host_session_id": _uuid(row, "host_session_id"),
            "audience": _text(row, "host"),
            "employee_version_digest": _text(row, "employee_version_digest"),
        }

    def _fetch(
        self,
        statement: sa.TextClause,
        *,
        row: Mapping[str, object],
        principal: VerifiedRuntimePrincipal,
    ) -> Mapping[str, object]:
        def read(connection: object) -> Mapping[str, object]:
            self._set_context(connection, principal)
            result = connection.execute(statement, self._parameters(row, principal))
            value = result.mappings().one_or_none()
            if not isinstance(value, Mapping):
                raise ControlPlaneProjectionOwnerUnavailable(
                    "owner projection snapshot is unavailable"
                )
            return value

        if self._engine is not None:
            with self._engine.begin() as connection:
                value = read(connection)
        else:
            value = read(self._connection)
        if not isinstance(value, Mapping):
            raise ControlPlaneProjectionOwnerUnavailable(
                "owner projection snapshot is unavailable"
            )
        self._assert_snapshot(value, row=row, principal=principal)
        return value

    @staticmethod
    def _assert_snapshot(
        snapshot: Mapping[str, object],
        *,
        row: Mapping[str, object],
        principal: VerifiedRuntimePrincipal,
    ) -> None:
        for key, expected in (
            ("tenant_id", principal.tenant_id),
            ("human_subject_id", principal.human_id),
            ("employee_subject_id", principal.employee_id),
            ("host_session_id", _uuid(row, "host_session_id")),
        ):
            if _uuid(snapshot, key) != expected:
                raise ControlPlaneProjectionOwnerUnavailable(
                    "owner snapshot subject binding is invalid"
                )
        if _text(snapshot, "audience") != _text(row, "host"):
            raise ControlPlaneProjectionOwnerUnavailable(
                "owner snapshot audience is invalid"
            )
        expiry = _row_value(snapshot, "expires_at")
        if not isinstance(expiry, datetime) or expiry.tzinfo is None:
            raise ControlPlaneProjectionOwnerUnavailable(
                "owner snapshot expiry is invalid"
            )
        if expiry.astimezone(UTC) <= datetime.now(UTC):
            raise ControlPlaneProjectionOwnerUnavailable(
                "owner projection snapshot has expired"
            )

    def get_user_context(
        self, *, row: Mapping[str, object], principal: VerifiedRuntimePrincipal
    ) -> BoundUserContextProjection:
        snapshot = self._fetch(_USER_CONTEXT_SQL, row=row, principal=principal)
        payload = _payload(snapshot)
        try:
            context = BoundUserContextProjection.model_validate(payload)
        except Exception as error:
            raise ControlPlaneProjectionOwnerUnavailable(
                "invalid user context projection from owner"
            ) from error
        if context.digest != _text(snapshot, "projection_digest"):
            raise ControlPlaneProjectionOwnerUnavailable(
                "user context projection digest mismatch"
            )
        if (
            context.tenant_id != str(principal.tenant_id)
            or context.human_id != str(principal.human_id)
            or context.audience != _text(row, "host")
            or context.policy_watermark != principal.policy_watermark
            or context.relationship_watermark != principal.relationship_watermark
            or context.revocation_watermark != principal.revocation_watermark
        ):
            raise ControlPlaneProjectionOwnerUnavailable(
                "user context projection binding is stale"
            )
        return context

    def get_capability_catalog(
        self, *, row: Mapping[str, object], principal: VerifiedRuntimePrincipal
    ) -> CapabilityCatalog:
        snapshot = self._fetch(_CAPABILITY_CATALOG_SQL, row=row, principal=principal)
        payload = _payload(snapshot)
        try:
            catalog = CapabilityCatalog.model_validate(payload)
        except Exception as error:
            raise ControlPlaneProjectionOwnerUnavailable(
                "invalid capability catalog projection from owner"
            ) from error
        if catalog.digest != _text(snapshot, "projection_digest"):
            raise ControlPlaneProjectionOwnerUnavailable(
                "capability catalog digest mismatch"
            )
        if (
            catalog.tenant_id != str(principal.tenant_id)
            or catalog.audience != _text(row, "host")
            or catalog.employee_version_digest != _text(row, "employee_version_digest")
        ):
            raise ControlPlaneProjectionOwnerUnavailable(
                "capability catalog binding is stale"
            )
        return catalog


__all__ = [
    "ControlPlaneProjectionOwnerUnavailable",
    "PostgresControlPlaneProjectionReader",
]
