"""Contract tests for the independent Control Plane projection owner."""

from __future__ import annotations

from datetime import UTC, datetime, timedelta
from uuid import UUID, uuid4

import pytest
from mate_kernel.control_plane.contracts import (
    BootstrapSubject,
    BoundUserContextProjection,
    EffectiveContext,
)
from mate_kernel.runtime.contracts import CapabilityCatalog, CapabilityDescriptor
from types import SimpleNamespace

from mate_platform.employee_control.projection_owner import (
    ControlPlaneProjectionOwnerUnavailable,
    PostgresControlPlaneProjectionReader,
)


TENANT = UUID("10000000-0000-0000-0000-000000000001")
HUMAN = UUID("10000000-0000-0000-0000-000000000002")
EMPLOYEE = UUID("10000000-0000-0000-0000-000000000003")
HOST_SESSION = UUID("10000000-0000-0000-0000-000000000004")
VERSION_DIGEST = "a" * 64


def _principal() -> SimpleNamespace:
    return SimpleNamespace(
        tenant_id=TENANT,
        human_id=HUMAN,
        employee_id=EMPLOYEE,
        correlation_id=uuid4(),
        authorization_digest="b" * 64,
        policy_watermark="11",
        relationship_watermark="12",
        revocation_watermark="13",
    )


def _context() -> BoundUserContextProjection:
    return BoundUserContextProjection.issue(
        BootstrapSubject(
            tenant_id=str(TENANT),
            human_id=str(HUMAN),
            host_instance_id="owner-host-instance",
            audience="codex",
            policy_watermark="11",
        ),
        EffectiveContext(display_name="Owner test user"),
        datetime.now(UTC) + timedelta(hours=1),
        relationship_watermark="12",
        config_watermark="config-1",
        revocation_watermark="13",
    )


def _catalog() -> CapabilityCatalog:
    return CapabilityCatalog.issue(
        tenant_id=str(TENANT),
        catalog_id="catalog-1",
        employee_version_digest=VERSION_DIGEST,
        capabilities=(
            CapabilityDescriptor(
                capability_id="orders.read",
                display_name="Read orders",
                description="Read order data",
                invocation_kind="READ_ONLY",
                input_schema_digest="c" * 64,
                output_schema_digest="d" * 64,
            ),
        ),
        source_watermark="source-1",
        audience="codex",
        expires_at=datetime.now(UTC) + timedelta(hours=1),
    )


class _Mappings:
    def __init__(self, row: dict[str, object] | None) -> None:
        self._row = row

    def one_or_none(self) -> dict[str, object] | None:
        return self._row


class _Result:
    def __init__(self, row: dict[str, object] | None) -> None:
        self._row = row

    def mappings(self) -> _Mappings:
        return _Mappings(self._row)


class _OwnerConnection:
    def __init__(self, rows: dict[str, dict[str, object]]) -> None:
        self.rows = rows
        self.statements: list[str] = []

    def execute(self, statement: object, parameters: dict[str, object] | None = None) -> _Result:
        del parameters
        sql = getattr(statement, "text", str(statement))
        self.statements.append(sql)
        kind = "USER_CONTEXT" if "projection_kind = 'USER_CONTEXT'" in sql else "CAPABILITY_CATALOG"
        return _Result(self.rows.get(kind))

    def exec_driver_sql(self, statement: str, parameters: object = None) -> _Result:
        del parameters
        self.statements.append(statement)
        return _Result(None)


def _row(*, payload: dict[str, object], digest: str, kind: str) -> dict[str, object]:
    return {
        "tenant_id": TENANT,
        "human_subject_id": HUMAN,
        "employee_subject_id": EMPLOYEE,
        "host_session_id": HOST_SESSION,
        "audience": "codex",
        "projection_kind": kind,
        "projection_digest": digest,
        "payload": payload,
        "employee_version_digest": VERSION_DIGEST,
        "expires_at": datetime.now(UTC) + timedelta(hours=1),
    }


def test_owner_reader_loads_both_contracts_from_owner_snapshot_rows() -> None:
    context = _context()
    catalog = _catalog()
    connection = _OwnerConnection(
        {
            "USER_CONTEXT": _row(
                payload=context.model_dump(mode="json"),
                digest=context.digest,
                kind="USER_CONTEXT",
            ),
            "CAPABILITY_CATALOG": _row(
                payload=catalog.model_dump(mode="json"),
                digest=catalog.digest,
                kind="CAPABILITY_CATALOG",
            ),
        }
    )
    reader = PostgresControlPlaneProjectionReader(connection)
    principal = _principal()
    runtime_row = {
        "host_session_id": HOST_SESSION,
        "host": "codex",
        "employee_version_digest": VERSION_DIGEST,
    }

    assert reader.get_user_context(row=runtime_row, principal=principal) == context
    assert reader.get_capability_catalog(row=runtime_row, principal=principal) == catalog
    assert sum("control_plane_projection_snapshots" in statement for statement in connection.statements) == 2


def test_owner_reader_rejects_tampered_contract_payload_before_runtime_consumption() -> None:
    context = _context()
    payload = context.model_dump(mode="json")
    payload["display_name"] = "tampered"
    connection = _OwnerConnection(
        {
            "USER_CONTEXT": _row(payload=payload, digest=context.digest, kind="USER_CONTEXT"),
        }
    )

    with pytest.raises(ControlPlaneProjectionOwnerUnavailable, match="invalid user context"):
        PostgresControlPlaneProjectionReader(connection).get_user_context(
            row={
                "host_session_id": HOST_SESSION,
                "host": "codex",
                "employee_version_digest": VERSION_DIGEST,
            },
            principal=_principal(),
        )


def test_owner_reader_requires_a_distinct_owner_connection_boundary() -> None:
    class RuntimeOnlyConnection:
        def execute(self, *_args: object, **_kwargs: object) -> object:
            raise AssertionError("not used")

    with pytest.raises(TypeError, match="owner connection"):
        PostgresControlPlaneProjectionReader(RuntimeOnlyConnection())
