"""Static contracts for the Control Plane V1 migration.

These tests deliberately exercise Alembic calls without a PostgreSQL target.
They do not represent live RLS, pooling, rollback, or deployment evidence.
"""

from __future__ import annotations

import importlib.util
import json
from dataclasses import dataclass
from pathlib import Path
from typing import Any

import sqlalchemy as sa


BACKEND_ROOT = Path(__file__).resolve().parents[3]
PROJECT_ROOT = BACKEND_ROOT.parent
REVISION_PATH = BACKEND_ROOT / "alembic" / "versions" / "0002_control_plane_v1.py"
CHAIN_PATH = PROJECT_ROOT / "acceptance" / "release" / "v1" / "migration-chain.yaml"
CONTROL_PLANE_TABLES = (
    "user_profiles",
    "user_preferences",
    "preference_candidates",
    "saved_views",
    "identity_links",
    "organization_units",
    "dynamic_roles",
    "permission_definitions",
    "relationship_tuples",
    "policy_versions",
    "sod_rules",
    "delegation_grants",
    "service_principals",
    "access_review_campaigns",
    "tenant_domains",
    "tenant_configs",
    "config_releases",
    "feature_flags",
    "quotas",
    "dictionaries",
    "notification_channels",
    "retention_policies",
    "control_plane_outbox",
)
COMMON_COLUMNS = {
    "tenant_id",
    "id",
    "resource_id",
    "version",
    "status",
    "created_at",
    "created_by",
    "updated_at",
    "updated_by",
    "digest",
    "audit_event_id",
    "outbox_event_id",
    "previous_version_id",
}


@dataclass(frozen=True)
class _Call:
    name: str
    args: tuple[object, ...]
    kwargs: dict[str, object]


class _Recorder:
    def __init__(self) -> None:
        self.calls: list[_Call] = []

    def create_table(self, *args: object, **kwargs: object) -> None:
        self.calls.append(_Call("create_table", args, dict(kwargs)))

    def drop_table(self, *args: object, **kwargs: object) -> None:
        self.calls.append(_Call("drop_table", args, dict(kwargs)))

    def execute(self, *args: object, **kwargs: object) -> None:
        self.calls.append(_Call("execute", args, dict(kwargs)))

    @property
    def create_table_names(self) -> set[str]:
        return {call.args[0] for call in self.calls if call.name == "create_table" and isinstance(call.args[0], str)}

    def table(self, name: str) -> _Call:
        return next(call for call in self.calls if call.name == "create_table" and call.args[0] == name)


def _module() -> Any:
    spec = importlib.util.spec_from_file_location("migration_0002_control_plane_v1", REVISION_PATH)
    assert spec is not None and spec.loader is not None
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def _trace(method: str) -> _Recorder:
    module = _module()
    recorder = _Recorder()
    original = module.op
    try:
        module.op = recorder
        getattr(module, method)()
    finally:
        module.op = original
    return recorder


def _columns(call: _Call) -> set[str]:
    return {argument.name for argument in call.args if isinstance(argument, sa.Column)}


def _foreign_key_targets(call: _Call) -> set[str]:
    return {
        foreign_key.target_fullname
        for argument in call.args
        if isinstance(argument, sa.ForeignKeyConstraint)
        for foreign_key in argument.elements
    }


def _sql(trace: _Recorder) -> str:
    return " ".join(str(call.args[0]) for call in trace.calls if call.name == "execute").lower()


def test_upgrade_registers_exactly_the_twenty_three_control_plane_tables_with_shared_version_columns() -> None:
    """Missing a lifecycle table or its tenant/version/audit fields loses storage authority."""
    trace = _trace("upgrade")

    assert trace.create_table_names == set(CONTROL_PLANE_TABLES)
    for table_name in CONTROL_PLANE_TABLES:
        assert COMMON_COLUMNS <= _columns(trace.table(table_name))


def test_upgrade_binds_human_identity_rows_and_tenant_domains_to_foundation_roots() -> None:
    """A second tenant root or non-human identity link would violate the foundation boundary."""
    trace = _trace("upgrade")
    source = REVISION_PATH.read_text(encoding="utf-8")

    for table_name in ("user_profiles", "identity_links"):
        assert "platform_subjects.subject_id" in _foreign_key_targets(trace.table(table_name))
    assert "platform_tenants.tenant_id" in _foreign_key_targets(trace.table("tenant_domains"))
    assert "platform_tenants" in source
    assert "tenant_registry" not in source


def test_upgrade_enables_rls_with_only_the_canonical_tenant_guc_and_appends_facts_after_writes() -> None:
    """Changing the policy GUC or using a mutating audit trigger would break tenant isolation."""
    sql = _sql(_trace("upgrade"))

    for table_name in CONTROL_PLANE_TABLES:
        assert f"alter table {table_name} enable row level security" in sql
        assert f"create policy {table_name}_tenant_isolation" in sql
    assert "current_setting('app.tenant_id', true)::uuid" in sql
    assert "app.current_tenant_id" not in sql
    assert "after insert or update" in sql
    assert "append_control_plane_change" in sql
    assert "before update or delete" in sql
    assert "reject_published_control_plane_mutation" in sql


def test_downgrade_removes_only_control_plane_objects_and_preserves_platform_foundation() -> None:
    """A broad downgrade could destroy the tenant root or foundation audit history."""
    trace = _trace("downgrade")
    sql = _sql(trace)
    dropped = {call.args[0] for call in trace.calls if call.name == "drop_table" and isinstance(call.args[0], str)}

    assert dropped == set(CONTROL_PLANE_TABLES)
    assert "drop table if exists platform_tenants" not in sql
    assert "drop table if exists audit_events" not in sql
    assert "drop table if exists outbox_events" not in sql


def test_migration_chain_claims_all_and_only_the_control_plane_tables() -> None:
    """A missing or foundation-owned chain claim makes migration ownership ambiguous."""
    chain = json.loads(CHAIN_PATH.read_text(encoding="utf-8"))
    entry = next(item for item in chain["migrations"] if item["revision"] == "0002_control_plane_v1")

    assert set(entry["owned_objects"]) == {f"table:{table_name}" for table_name in CONTROL_PLANE_TABLES}
