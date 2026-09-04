"""Repository boundary tests for tenant-scoped control-plane persistence."""

from __future__ import annotations

import hashlib
import json
import sys
from pathlib import Path
from uuid import UUID, uuid4

import pytest


BACKEND_ROOT = Path(__file__).resolve().parents[3]
sys.path.insert(0, str(BACKEND_ROOT / "services" / "control-plane" / "src"))
sys.path.insert(0, str(BACKEND_ROOT / "packages" / "mate-kernel" / "src"))

from mate_control_plane.domain.control_plane import (  # noqa: E402
    ALL_RESOURCE_TYPES,
    ControlPlaneRepository,
    DraftResource,
    NotFound,
    Principal,
    ResourceRef,
)
from mate_kernel.control_plane.contracts import LifecycleCommand  # noqa: E402


class _Result:
    def __init__(self, row: dict[str, object] | None) -> None:
        self._row = row

    def mappings(self) -> "_Result":
        return self

    def one_or_none(self) -> dict[str, object] | None:
        return self._row


class RecordingSession:
    """Minimal database boundary double; PostgreSQL itself is unavailable here."""

    def __init__(self, rows: list[dict[str, object] | None]) -> None:
        self._rows = iter(rows)
        self.statements: list[str] = []
        self.parameters: list[dict[str, object]] = []

    def execute(self, statement: object, parameters: dict[str, object] | None = None) -> _Result:
        self.statements.append(str(statement))
        self.parameters.append(parameters or {})
        if str(statement).startswith("SET LOCAL"):
            return _Result(None)
        return _Result(next(self._rows))


def _actor(tenant_id: UUID) -> Principal:
    return Principal(tenant_id=tenant_id, principal_id=uuid4(), correlation_id=uuid4())


def _version_row(*, tenant_id: UUID, resource_id: UUID, version: int, status: str = "DRAFT") -> dict[str, object]:
    return {
        "id": uuid4(),
        "tenant_id": tenant_id,
        "resource_id": resource_id,
        "version": version,
        "status": status,
        "digest": "a" * 64,
        "natural_key": "approver",
    }


def test_create_draft_sets_only_canonical_transaction_context_before_its_tenant_bound_write() -> None:
    """Omitting SET LOCAL or reviving the obsolete GUC would leak pooled tenant context."""
    tenant_id = uuid4()
    actor = _actor(tenant_id)
    resource_id = uuid4()
    session = RecordingSession([_version_row(tenant_id=tenant_id, resource_id=resource_id, version=1)])

    created = ControlPlaneRepository(session).create_draft(
        DraftResource(
            resource_type="dynamic_roles",
            resource_id=resource_id,
            natural_key="approver",
            payload={"name": "approver"},
            idempotency_key="draft-role-1",
        ),
        actor,
    )

    assert created.tenant_id == tenant_id
    assert created.status == "DRAFT"
    assert session.statements[:3] == [
        f"SET LOCAL app.tenant_id = '{tenant_id}'",
        f"SET LOCAL app.principal_id = '{actor.principal_id}'",
        f"SET LOCAL app.correlation_id = '{actor.correlation_id}'",
    ]
    assert "app.current_tenant_id" not in " ".join(session.statements)
    assert "tenant_id" in session.parameters[-1]
    assert session.parameters[-1]["tenant_id"] == tenant_id


def test_tenant_b_cannot_select_or_confirm_tenant_a_role() -> None:
    """Dropping the tenant predicate must not expose another tenant's role or publish it."""
    tenant_a = uuid4()
    tenant_b = uuid4()
    role_id = uuid4()
    session = RecordingSession([None, None])
    repository = ControlPlaneRepository(session)
    actor_b = _actor(tenant_b)

    with pytest.raises(NotFound):
        repository.impact(ResourceRef(resource_type="dynamic_roles", resource_id=role_id), actor_b)
    with pytest.raises(NotFound):
        repository.publish(
            LifecycleCommand(
                resource_id=role_id,
                expected_version=1,
                action="publish",
                impact_digest="b" * 64,
            ),
            actor_b,
        )

    query_text = " ".join(session.statements)
    assert "WHERE tenant_id = :tenant_id" in query_text
    assert tenant_a not in [parameters.get("tenant_id") for parameters in session.parameters]
    assert all(parameters.get("tenant_id") in (None, tenant_b) for parameters in session.parameters)


def test_principal_rejects_a_malformed_tenant_before_it_can_reach_a_uuid_cast() -> None:
    """Passing a non-UUID tenant context to PostgreSQL would turn a bad request into an RLS cast failure."""
    with pytest.raises(ValueError, match="tenant_id must be a UUID"):
        Principal(tenant_id="tenant-b", principal_id=uuid4(), correlation_id=uuid4())  # type: ignore[arg-type]


def test_draft_resource_rejects_runtime_and_authority_payload_fields() -> None:
    """A generic JSON payload must not become a backdoor for Runtime or token authority."""
    with pytest.raises(ValueError, match="forbidden payload field"):
        DraftResource(
            resource_type="my_work_view_state", resource_id=uuid4(), natural_key="mine",
            payload={"run_id": "r-1"}, idempotency_key="work-view-1",
        )


def test_publish_creates_a_new_immutable_version_in_the_referenced_resource_table() -> None:
    """Hard-coding roles would publish the wrong lifecycle resource and violate its table ownership."""
    tenant_id = uuid4()
    actor = _actor(tenant_id)
    resource_id = uuid4()
    current = _version_row(tenant_id=tenant_id, resource_id=resource_id, version=1)
    current["resource_type"] = "tenant_configs"
    published = _version_row(tenant_id=tenant_id, resource_id=resource_id, version=2, status="PUBLISHED")
    session = RecordingSession([current, published])
    impact_digest = hashlib.sha256(
        json.dumps(
            {"resource_id": str(resource_id), "version": 1, "digest": "a" * 64},
            sort_keys=True,
            separators=(",", ":"),
        ).encode("utf-8")
    ).hexdigest()

    result = ControlPlaneRepository(session).publish(
        LifecycleCommand(
            resource_id=resource_id,
            expected_version=1,
            action="publish",
            impact_digest=impact_digest,
        ),
        actor,
    )

    assert result.version == 2
    assert result.status == "PUBLISHED"
    assert "INSERT INTO tenant_configs" in session.statements[-1]
    assert "previous_version_id" in session.statements[-1]


@pytest.mark.parametrize("resource_type", sorted(ALL_RESOURCE_TYPES))
def test_every_control_plane_resource_sets_fresh_context_for_each_pooled_borrower(resource_type: str) -> None:
    """A missing, stale, or cross-tenant tenant setting must fail closed for every resource table."""
    session = RecordingSession([None, None])
    repository = ControlPlaneRepository(session)
    resource_id = uuid4()

    with pytest.raises(NotFound):
        repository.impact(ResourceRef(resource_type=resource_type, resource_id=resource_id), _actor(uuid4()))
    with pytest.raises(NotFound):
        repository.impact(ResourceRef(resource_type=resource_type, resource_id=resource_id), _actor(uuid4()))

    set_statements = [statement for statement in session.statements if statement.startswith("SET LOCAL")]
    assert len(set_statements) == 6
    assert "app.current_tenant_id" not in " ".join(set_statements)
