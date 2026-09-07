"""Disposable-profile entry point for the PostgreSQL-backed Runtime API.

This process is intentionally separate from the Sprint 1.1 M02 shim.  It has
no in-memory fallback: the API is bound to PostgreSQL, and every request that
crosses the Runtime boundary must carry a server-verifiable Runtime
assertion.  Projection reads are composed by the Runtime source from current
Runtime facts and an explicit Control Plane owner adapter.  The owner adapter
is deliberately injected per request; Runtime never selects Control Plane
tables through its own database session.
"""

from __future__ import annotations

import base64
import binascii
import os
from collections.abc import Callable
from datetime import UTC, datetime, timedelta
from decimal import Decimal
from typing import Any
from uuid import UUID, uuid4

import sqlalchemy as sa
from fastapi import HTTPException, Request, status
from fastapi.responses import JSONResponse
from mate_kernel.runtime.contracts import LeaseToken, RunCheckpoint, WorkItemPriority
from mate_platform.employee_control.projection_owner import (
    PostgresControlPlaneProjectionReader,
)
from mate_tech_orchestrator.api.app import create_app
from mate_tech_orchestrator.api.employees import PostgresEmployeeService
from mate_tech_orchestrator.repositories.sql_store import (
    RuntimeAuthenticationAssertion,
    RuntimeAuthenticationAssertionError,
    RuntimeAuthenticationAssertionValidator,
    RuntimePrincipalRevoked,
    RuntimePrincipalVerifier,
    VerifiedRuntimePrincipal,
)
from mate_tech_orchestrator.runtime.projections import (
    ControlPlaneProjectionReader,
    PostgresProjectionSource,
)
from mate_tech_orchestrator.runtime.repository import _UNSET, RuntimeRepository
from pydantic import BaseModel, ConfigDict, Field, ValidationError
from sqlalchemy import Engine, create_engine
from sqlalchemy.exc import SQLAlchemyError


class RuntimeAssertionHeaders(BaseModel):
    """Closed transport shape for the signed Runtime assertion."""

    model_config = ConfigDict(extra="forbid", strict=True, frozen=True)

    issuer: str = Field(min_length=1, max_length=256)
    audience: str = Field(min_length=1, max_length=256)
    tenant_id: UUID
    human_id: UUID
    employee_id: UUID
    correlation_id: UUID
    authorization_digest: str = Field(pattern=r"^[a-f0-9]{64}$")
    policy_watermark: str = Field(min_length=1, max_length=128)
    relationship_watermark: str = Field(min_length=1, max_length=128)
    revocation_watermark: str = Field(min_length=1, max_length=128)
    signature: str = Field(min_length=1, max_length=512)


_HEADER_NAMES: dict[str, str] = {
    "issuer": "X-Meta-Runtime-Issuer",
    "audience": "X-Meta-Runtime-Audience",
    "tenant_id": "X-Meta-Runtime-Tenant-Id",
    "human_id": "X-Meta-Runtime-Human-Id",
    "employee_id": "X-Meta-Runtime-Employee-Id",
    "correlation_id": "X-Meta-Runtime-Correlation-Id",
    "authorization_digest": "X-Meta-Runtime-Authorization-Digest",
    "policy_watermark": "X-Meta-Runtime-Policy-Watermark",
    "relationship_watermark": "X-Meta-Runtime-Relationship-Watermark",
    "revocation_watermark": "X-Meta-Runtime-Revocation-Watermark",
    "signature": "X-Meta-Runtime-Signature",
}


def _assertion_from_headers(
    headers: RuntimeAssertionHeaders, *, signature: bytes
) -> RuntimeAuthenticationAssertion:
    return RuntimeAuthenticationAssertion(
        issuer=headers.issuer,
        audience=headers.audience,
        tenant_id=headers.tenant_id,
        human_id=headers.human_id,
        employee_id=headers.employee_id,
        correlation_id=headers.correlation_id,
        authorization_digest=headers.authorization_digest,
        policy_watermark=headers.policy_watermark,
        relationship_watermark=headers.relationship_watermark,
        revocation_watermark=headers.revocation_watermark,
        signature=signature,
    )


def parse_runtime_assertion(
    headers: RuntimeAssertionHeaders,
    *,
    verification_key: bytes,
    trusted_issuer: str,
    trusted_audience: str,
) -> RuntimeAuthenticationAssertion:
    """Decode and verify the transport assertion before database access."""

    try:
        signature = base64.b64decode(headers.signature.encode("ascii"), validate=True)
    except (UnicodeEncodeError, binascii.Error) as error:
        raise ValueError("invalid Runtime assertion signature encoding") from error
    assertion = _assertion_from_headers(headers, signature=signature)
    try:
        RuntimeAuthenticationAssertionValidator(
            trusted_issuer=trusted_issuer,
            trusted_audience=trusted_audience,
            verification_key=verification_key,
        ).validate(assertion)
    except RuntimeAuthenticationAssertionError as error:
        raise ValueError("invalid Runtime assertion") from error
    return assertion


def _read_headers(request: Request) -> RuntimeAssertionHeaders:
    values = {
        field: request.headers.get(header) for field, header in _HEADER_NAMES.items()
    }
    try:
        return RuntimeAssertionHeaders.model_validate(values, strict=False)
    except ValidationError as error:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail={
                "code": "AUTH_CONTEXT_REQUIRED",
                "message": "a complete signed Runtime assertion is required",
            },
        ) from error


class DatabaseProjectionSource:
    """Bind the Runtime projection source to a Control Plane owner adapter.

    ``PostgresProjectionSource`` owns the Runtime-side SQL and watermark
    fencing.  The Control Plane side is a separate, explicit dependency.  A
    factory is used instead of retaining a SQL connection so each request has
    an independent transaction and deployments can provide a distinct
    owner-role connection pool.  Omitting the factory is a safe configuration
    error: projection reads fail closed rather than fabricating a context or
    catalog from ledger rows.
    """

    def __init__(
        self,
        engine: Engine,
        control_plane_reader_factory: Callable[[], ControlPlaneProjectionReader]
        | None = None,
    ) -> None:
        self.engine = engine
        self._control_plane_reader_factory = control_plane_reader_factory

    def _source(self, connection: object) -> PostgresProjectionSource:
        factory = self._control_plane_reader_factory
        if factory is None:
            from mate_tech_orchestrator.runtime.projections import (
                ProjectionAuthorityUnavailable,
            )

            raise ProjectionAuthorityUnavailable(
                "Control Plane projection owner adapter is not configured"
            )
        # The zero-argument factory is intentional: an implementation must
        # obtain an owner-role connection/client itself and cannot accidentally
        # read Control Plane tables through the Runtime transaction.
        reader = factory()
        return PostgresProjectionSource(connection, reader)

    def get_host_runtime_projection(
        self, host_session_id: UUID, principal: VerifiedRuntimePrincipal
    ) -> Any:
        with self.engine.begin() as connection:
            return self._source(connection).get_host_runtime_projection(
                host_session_id, principal
            )

    def get_run_availability(
        self, run_id: UUID, principal: VerifiedRuntimePrincipal
    ) -> tuple[Any, ...]:
        with self.engine.begin() as connection:
            return self._source(connection).get_run_availability(run_id, principal)

    def list_employee_projections(
        self, principal: VerifiedRuntimePrincipal
    ) -> tuple[Any, ...]:
        with self.engine.begin() as connection:
            return self._source(connection).list_employee_projections(principal)


class DatabaseRuntimeService:
    """Request-safe facade that creates one transaction per Runtime command."""

    def __init__(self, engine: Engine) -> None:
        self.engine = engine

    def create_business_session(
        self,
        *,
        session_key: str,
        user_context_projection_digest: str,
        idempotency_key: str,
        principal: VerifiedRuntimePrincipal,
    ) -> Any:
        with self.engine.begin() as connection:
            return RuntimeRepository(connection).create_business_session(
                session_key=session_key,
                user_context_projection_digest=user_context_projection_digest,
                idempotency_key=idempotency_key,
                principal=principal,
            )

    def create_work_item(
        self,
        *,
        business_session_id: UUID,
        work_item_key: str,
        scopes: frozenset[str],
        budget: Decimal | int,
        deadline: datetime,
        idempotency_key: str,
        principal: VerifiedRuntimePrincipal,
        assigned_employee_instance_id: UUID | None = None,
        priority: WorkItemPriority = "NORMAL",
        dependency_ids: tuple[UUID, ...] = (),
    ) -> Any:
        with self.engine.begin() as connection:
            return RuntimeRepository(connection).create_work_item(
                business_session_id=business_session_id,
                work_item_key=work_item_key,
                scopes=scopes,
                budget=budget,
                deadline=deadline,
                idempotency_key=idempotency_key,
                principal=principal,
                assigned_employee_instance_id=assigned_employee_instance_id,
                priority=priority,
                dependency_ids=dependency_ids,
            )

    def update_work_item(
        self,
        *,
        work_item_id: UUID,
        expected_state_version: int,
        priority: WorkItemPriority | object = _UNSET,
        scopes: frozenset[str] | object = _UNSET,
        budget: Decimal | object = _UNSET,
        assigned_employee_instance_id: UUID | None | object = _UNSET,
        deadline: datetime | object = _UNSET,
        idempotency_key: str,
        principal: VerifiedRuntimePrincipal,
        dependency_ids: tuple[UUID, ...] | None = None,
    ) -> Any:
        with self.engine.begin() as connection:
            return RuntimeRepository(connection).update_work_item(
                work_item_id=work_item_id,
                expected_state_version=expected_state_version,
                priority=priority,
                scopes=scopes,
                budget=budget,
                assigned_employee_instance_id=assigned_employee_instance_id,
                deadline=deadline,
                idempotency_key=idempotency_key,
                principal=principal,
                dependency_ids=dependency_ids,
            )

    def get_work_item(
        self, work_item_id: UUID, principal: VerifiedRuntimePrincipal
    ) -> Any:
        with self.engine.begin() as connection:
            return RuntimeRepository(connection).get_work_item(work_item_id, principal)

    def create_run(self, *, principal: VerifiedRuntimePrincipal, **values: Any) -> Any:
        with self.engine.begin() as connection:
            return RuntimeRepository(connection).create_run(
                principal=principal,
                **values,
            )

    def open_host_session(
        self, *, principal: VerifiedRuntimePrincipal, **values: Any
    ) -> Any:
        with self.engine.begin() as connection:
            ttl = timedelta(
                seconds=int(
                    os.environ.get(
                        "METAPLATFORM_RUNTIME_HOST_SESSION_TTL_SECONDS", "3600"
                    )
                )
            )
            return RuntimeRepository(connection).open_host_session(
                principal=principal, ttl=ttl, **values
            )

    def get_host_session(
        self, host_session_id: UUID, principal: VerifiedRuntimePrincipal
    ) -> Any:
        with self.engine.begin() as connection:
            return RuntimeRepository(connection).get_host_session(
                host_session_id, principal
            )

    def get_lease(
        self, run_id: UUID, principal: VerifiedRuntimePrincipal
    ) -> Any:
        with self.engine.begin() as connection:
            return RuntimeRepository(connection).get_lease(run_id, principal)

    def list_leases(
        self, run_id: UUID, principal: VerifiedRuntimePrincipal
    ) -> tuple[Any, ...]:
        with self.engine.begin() as connection:
            return RuntimeRepository(connection).list_leases(run_id, principal)

    def get_checkpoint(
        self, run_id: UUID, sequence: int, principal: VerifiedRuntimePrincipal
    ) -> Any:
        with self.engine.begin() as connection:
            return RuntimeRepository(connection).get_checkpoint(
                run_id, sequence, principal
            )

    def list_checkpoints(
        self, run_id: UUID, principal: VerifiedRuntimePrincipal
    ) -> tuple[Any, ...]:
        with self.engine.begin() as connection:
            return RuntimeRepository(connection).list_checkpoints(run_id, principal)

    def get_subrun(
        self, run_id: UUID, subrun_id: UUID, principal: VerifiedRuntimePrincipal
    ) -> Any:
        with self.engine.begin() as connection:
            return RuntimeRepository(connection).get_subrun(
                run_id, subrun_id, principal
            )

    def list_subruns(
        self, run_id: UUID, principal: VerifiedRuntimePrincipal
    ) -> tuple[Any, ...]:
        with self.engine.begin() as connection:
            return RuntimeRepository(connection).list_subruns(run_id, principal)

    def acquire_lease(
        self,
        run_id: UUID,
        host_session_id: UUID,
        expected_epoch: int,
        ttl_seconds: int,
        principal: VerifiedRuntimePrincipal,
    ) -> Any:
        with self.engine.begin() as connection:
            return RuntimeRepository(connection).acquire_lease(
                run_id,
                host_session_id,
                expected_epoch,
                timedelta(seconds=ttl_seconds),
                principal,
            )

    def append_checkpoint(
        self,
        *,
        run_id: UUID,
        state_ref: str,
        state_digest: str,
        employee_version_digest: str,
        authorization_digest: str,
        lease: LeaseToken,
        idempotency_key: str,
        principal: VerifiedRuntimePrincipal,
    ) -> Any:
        with self.engine.begin() as connection:
            repository = RuntimeRepository(connection)
            # Runtime roles are NOINHERIT; all ledger reads must run inside
            # the repository's verified SET LOCAL ROLE/context boundary.
            with repository.transaction(principal):
                sequence = int(
                    connection.execute(
                        sa.text(
                            "SELECT COALESCE(MAX(sequence), 0) + 1 FROM checkpoints "
                            "WHERE tenant_id = :tenant_id AND run_id = :run_id"
                        ),
                        {"tenant_id": principal.tenant_id, "run_id": run_id},
                    ).scalar_one()
                )
            checkpoint = RunCheckpoint(
                id=uuid4(),
                tenant_id=str(principal.tenant_id),
                run_id=run_id,
                sequence=sequence,
                state_ref=state_ref,
                state_digest=state_digest,
                employee_version_digest=employee_version_digest,
                authorization_digest=authorization_digest,
                created_at=datetime.now(UTC),
            )
            return repository.put_checkpoint(
                checkpoint,
                lease=lease,
                idempotency_key=idempotency_key,
                principal=principal,
            )

    def get_run(self, run_id: UUID, principal: VerifiedRuntimePrincipal) -> Any:
        with self.engine.begin() as connection:
            return RuntimeRepository(connection).get_run(run_id, principal)

    def get_runtime_command(
        self,
        run_id: UUID,
        idempotency_key: str,
        principal: VerifiedRuntimePrincipal,
    ) -> Any:
        with self.engine.begin() as connection:
            return RuntimeRepository(connection).get_runtime_command(
                run_id, idempotency_key, principal
            )

    def list_dead_letter_queue(
        self, *, principal: VerifiedRuntimePrincipal, limit: int = 100
    ) -> Any:
        try:
            with self.engine.begin() as connection:
                return RuntimeRepository(connection).list_dead_letter_queue(
                    principal=principal, limit=limit
                )
        except SQLAlchemyError as error:
            # A missing migration, denied relation, or broken authority must
            # remain fail-closed and never be presented as an empty DLQ.
            from mate_tech_orchestrator.api.runtime import RuntimeUnavailable

            raise RuntimeUnavailable("DLQ authority is unavailable") from error

    def transition_run(
        self,
        run_id: UUID,
        expected_state_version: int,
        command: Any,
        principal: VerifiedRuntimePrincipal,
    ) -> Any:
        with self.engine.begin() as connection:
            return RuntimeRepository(connection).transition_run(
                run_id, expected_state_version, command, principal
            )

    def create_subrun(
        self, parent: Any, request: Any, principal: VerifiedRuntimePrincipal
    ) -> Any:
        with self.engine.begin() as connection:
            return RuntimeRepository(connection).create_subrun(
                parent, request, principal
            )


def _health(engine: Engine) -> dict[str, str]:
    with engine.connect() as connection:
        ready = bool(
            connection.execute(
                sa.text("SELECT to_regclass('public.employee_runs') IS NOT NULL")
            ).scalar_one()
        )
    if not ready:
        raise RuntimeError("Runtime schema is not migrated")
    return {
        "status": "ok",
        "service": "runtime-api",
        "database": "ok",
        "runtime_schema": "ready",
    }


def create_runtime_app(
    *,
    engine: Engine,
    verification_key: bytes,
    control_plane_reader_factory: Callable[[], ControlPlaneProjectionReader]
    | None = None,
    control_plane_owner_engine: Engine | None = None,
):
    if not hasattr(engine, "connect"):
        raise TypeError("engine must provide a SQLAlchemy-compatible connect()")
    if len(verification_key) < 32:
        raise ValueError("verification_key must contain at least 32 bytes")
    if control_plane_reader_factory is None and control_plane_owner_engine is not None:
        control_plane_reader_factory = lambda: PostgresControlPlaneProjectionReader(
            control_plane_owner_engine
        )

    trusted_issuer = os.environ.get(
        "METAPLATFORM_RUNTIME_ISSUER", "https://auth.metaplatform.test"
    )
    trusted_audience = os.environ.get(
        "METAPLATFORM_RUNTIME_AUDIENCE", "metaplatform-runtime"
    )
    validator = RuntimeAuthenticationAssertionValidator(
        trusted_issuer=trusted_issuer,
        trusted_audience=trusted_audience,
        verification_key=verification_key,
    )

    def principal_provider(request: Request) -> VerifiedRuntimePrincipal:
        headers = _read_headers(request)
        try:
            assertion = parse_runtime_assertion(
                headers,
                verification_key=verification_key,
                trusted_issuer=trusted_issuer,
                trusted_audience=trusted_audience,
            )
            with engine.connect() as connection:
                return RuntimePrincipalVerifier(connection, validator).verify(assertion)
        except ValueError as error:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail={"code": "AUTH_CONTEXT_INVALID", "message": str(error)},
            ) from error
        except RuntimePrincipalRevoked as error:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail={
                    "code": "AUTH_CONTEXT_REVOKED",
                    "message": "Runtime authority revoked",
                },
            ) from error
        except RuntimeAuthenticationAssertionError as error:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail={
                    "code": "AUTH_CONTEXT_INVALID",
                    "message": "Runtime assertion rejected",
                },
            ) from error
        except SQLAlchemyError as error:
            raise HTTPException(
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                detail={
                    "code": "RUNTIME_UNAVAILABLE",
                    "message": "Runtime authority is unavailable",
                },
            ) from error

    app = create_app(
        projection_source=DatabaseProjectionSource(
            engine, control_plane_reader_factory=control_plane_reader_factory
        ),
        runtime_service=DatabaseRuntimeService(engine),
        employee_service=PostgresEmployeeService(engine),
        principal_provider=principal_provider,
    )

    @app.get("/healthz", include_in_schema=False)
    def healthz() -> dict[str, str]:
        try:
            return _health(engine)
        except SQLAlchemyError:
            return JSONResponse(
                status_code=503,
                content={
                    "code": "DATABASE_UNAVAILABLE",
                    "message": "database is unavailable",
                },
            )  # type: ignore[return-value]
        except RuntimeError as error:
            return JSONResponse(
                status_code=503,
                content={"code": "RUNTIME_SCHEMA_NOT_READY", "message": str(error)},
            )  # type: ignore[return-value]

    return app


def _required_env(name: str) -> str:
    value = os.environ.get(name, "").strip()
    if not value:
        raise RuntimeError(f"{name} is required")
    return value


def main() -> None:
    import uvicorn

    database_url = _required_env("METAPLATFORM_RUNTIME_DATABASE_URL")
    control_plane_database_url = _required_env(
        "METAPLATFORM_CONTROL_PLANE_DATABASE_URL"
    )
    key = _required_env("METAPLATFORM_RUNTIME_ASSERTION_KEY").encode("utf-8")
    runtime_engine = create_engine(database_url, pool_pre_ping=True)
    control_plane_engine = create_engine(control_plane_database_url, pool_pre_ping=True)
    app = create_runtime_app(
        engine=runtime_engine,
        verification_key=key,
        control_plane_owner_engine=control_plane_engine,
    )
    uvicorn.run(
        app, host="0.0.0.0", port=int(os.environ.get("PORT", "8080")), log_level="info"
    )


__all__ = [
    "DatabaseProjectionSource",
    "DatabaseRuntimeService",
    "RuntimeAssertionHeaders",
    "create_runtime_app",
    "parse_runtime_assertion",
]


if __name__ == "__main__":
    main()
