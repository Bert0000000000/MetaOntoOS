"""Static contracts for the Control Plane V1 migration.

These tests deliberately exercise Alembic calls without a PostgreSQL target.
They do not represent live RLS, pooling, rollback, or deployment evidence.
"""

from __future__ import annotations

import importlib.util
import json
import re
from dataclasses import dataclass
from pathlib import Path
from typing import Any

import sqlalchemy as sa

BACKEND_ROOT = Path(__file__).resolve().parents[3]
PROJECT_ROOT = BACKEND_ROOT.parent
REVISION_PATH = BACKEND_ROOT / "alembic" / "versions" / "0002_control_plane_v1.py"
ALEMBIC_ENV_PATH = BACKEND_ROOT / "alembic" / "env.py"
CHAIN_PATH = PROJECT_ROOT / "acceptance" / "release" / "v1" / "migration-chain.yaml"
CONTROL_PLANE_TABLES = (
    "user_profiles",
    "user_preferences",
    "preference_candidates",
    "user_consents",
    "projection_revocations",
    "saved_views",
    "my_work_view_state",
    "identity_links",
    "organization_units",
    "positions_groups",
    "dynamic_roles",
    "permission_definitions",
    "permission_packages",
    "relationship_tuples",
    "policy_versions",
    "role_assignments",
    "sod_rules",
    "delegation_grants",
    "service_principals",
    "access_review_campaigns",
    "tenant_domains",
    "config_schemas",
    "tenant_configs",
    "config_releases",
    "feature_flags",
    "quotas",
    "dictionaries",
    "notification_channels",
    "notification_templates",
    "themes_locales",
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
    "idempotency_operation",
    "idempotency_key",
    "natural_key",
}
NATURAL_COLUMNS = {
    "user_profiles": ("subject_id", "profile_key"),
    "user_preferences": ("subject_id", "preference_key"),
    "preference_candidates": ("subject_id", "candidate_key"),
    "user_consents": ("subject_id", "consent_scope", "purpose", "term"),
    "projection_revocations": ("audience", "session_key", "revocation_scope"),
    "saved_views": ("owner_subject_id", "view_key"),
    "my_work_view_state": ("subject_id", "view_key"),
    "identity_links": ("subject_id", "identity_provider", "external_subject"),
    "organization_units": ("org_unit_code",),
    "positions_groups": ("resource_kind", "position_group_key"),
    "dynamic_roles": ("role_code",),
    "permission_definitions": ("permission_code",),
    "permission_packages": ("package_key",),
    "relationship_tuples": ("tuple_key",),
    "policy_versions": ("resource_kind", "policy_key"),
    "role_assignments": ("assignment_key",),
    "sod_rules": ("rule_key",),
    "delegation_grants": ("grant_key",),
    "service_principals": ("client_key",),
    "access_review_campaigns": ("campaign_key",),
    "tenant_domains": ("resource_kind", "domain_name"),
    "config_schemas": ("schema_key",),
    "tenant_configs": ("config_key",),
    "config_releases": ("release_key",),
    "feature_flags": ("flag_key",),
    "quotas": ("resource_kind", "quota_key"),
    "dictionaries": ("resource_kind", "dictionary_key"),
    "notification_channels": ("resource_kind", "channel_key"),
    "notification_templates": ("template_key",),
    "themes_locales": ("resource_kind", "theme_locale_key"),
    "retention_policies": ("policy_key",),
    "control_plane_outbox": ("event_key",),
}
RESOURCE_KIND_VALUES = {
    "positions_groups": ("Position", "Group"),
    "policy_versions": ("PolicyDefinition", "Version"),
    "tenant_domains": ("TenantDomain", "Brand"),
    "quotas": ("Quota", "Budget"),
    "dictionaries": ("Dictionary", "Taxonomy"),
    "notification_channels": ("NotificationChannel", "Webhook"),
    "themes_locales": ("Theme", "Locale"),
}
MAPPED_LIFECYCLE_COLUMNS = {
    "user_consents": {"subject_id", "consent_scope", "purpose", "term", "revoked_at"},
    "projection_revocations": {"audience", "session_key", "revocation_scope"},
    "my_work_view_state": {"subject_id", "sort_state", "filter_state", "read_markers", "cache_cleared_at"},
    "positions_groups": {"resource_kind", "position_group_key"},
    "permission_packages": {"package_key"},
    "role_assignments": {"assignment_key"},
    "config_schemas": {"schema_key"},
    "notification_templates": {"template_key"},
    "themes_locales": {"resource_kind", "theme_locale_key"},
    "tenant_domains": {"resource_kind", "domain_name"},
    "quotas": {"resource_kind", "quota_key"},
    "dictionaries": {"resource_kind", "dictionary_key"},
    "notification_channels": {"resource_kind", "channel_key"},
    "policy_versions": {"resource_kind", "policy_key"},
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


def _unique_constraint_names(call: _Call) -> set[str | None]:
    return {
        argument.name
        for argument in call.args
        if isinstance(argument, sa.UniqueConstraint)
    }


def _constraint_columns(call: _Call, constraint_type: type[sa.ColumnCollectionConstraint]) -> dict[str | None, tuple[str, ...]]:
    return {
        argument.name: tuple(
            value if isinstance(value, str) else value.name
            for value in argument._pending_colargs
        )
        for argument in call.args
        if isinstance(argument, constraint_type)
    }


def _foreign_key_columns(call: _Call) -> dict[tuple[str, ...], tuple[str, ...]]:
    return {
        tuple(argument.column_keys): tuple(element.target_fullname for element in argument.elements)
        for argument in call.args
        if isinstance(argument, sa.ForeignKeyConstraint)
    }


def _check_constraints(call: _Call) -> dict[str | None, str]:
    return {
        argument.name: str(argument.sqltext)
        for argument in call.args
        if isinstance(argument, sa.CheckConstraint)
    }


def _sql(trace: _Recorder) -> str:
    return " ".join(str(call.args[0]) for call in trace.calls if call.name == "execute").lower()


def test_upgrade_registers_exactly_the_thirty_two_control_plane_tables_with_shared_version_columns() -> None:
    """Missing a lifecycle table or its tenant/version/audit fields loses storage authority."""
    trace = _trace("upgrade")

    assert trace.create_table_names == set(CONTROL_PLANE_TABLES)
    for table_name in CONTROL_PLANE_TABLES:
        assert COMMON_COLUMNS <= _columns(trace.table(table_name))
        constraints = _unique_constraint_names(trace.table(table_name))
        assert f"{table_name}_tenant_id_uq" in constraints
        assert f"{table_name}_natural_version_uq" in constraints
        assert f"{table_name}.id" in _foreign_key_targets(trace.table(table_name))


def test_upgrade_declares_exact_natural_uniqueness_idempotency_and_predecessor_columns() -> None:
    """Correct names with miswired columns must not pass the migration contract."""
    trace = _trace("upgrade")

    for table_name, natural_columns in NATURAL_COLUMNS.items():
        call = trace.table(table_name)
        uniques = _constraint_columns(call, sa.UniqueConstraint)
        foreign_keys = _foreign_key_columns(call)
        assert uniques[f"{table_name}_tenant_id_uq"] == ("tenant_id", "id")
        assert uniques[f"{table_name}_tenant_idempotency_uq"] == (
            "tenant_id",
            "idempotency_operation",
            "idempotency_key",
        )
        if table_name == "control_plane_outbox":
            assert uniques["control_plane_outbox_source_version_uq"] == ("tenant_id", "event_key")
            assert "control_plane_outbox_resource_version_uq" not in uniques
        else:
            assert uniques[f"{table_name}_resource_version_uq"] == (
                "tenant_id", "resource_id", "version",
            )
        assert uniques[f"{table_name}_natural_version_uq"] == (
            "tenant_id",
            *natural_columns,
            "version",
        )
        assert foreign_keys[("tenant_id", "previous_version_id")] == (
            f"{table_name}.tenant_id",
            f"{table_name}.id",
        )


def test_combined_lifecycle_tables_constrain_every_declared_resource_kind() -> None:
    """A discriminator column without its exact allowed kinds cannot separate combined lifecycles."""
    trace = _trace("upgrade")

    for table_name, values in RESOURCE_KIND_VALUES.items():
        checks = _check_constraints(trace.table(table_name))
        expression = checks[f"{table_name}_resource_kind_valid"]
        assert all(f"'{value}'" in expression for value in values)
        assert "resource_kind IN" in expression


def test_upgrade_forces_rls_binds_enabled_subjects_and_persists_idempotency() -> None:
    """A bypassable policy, unbound writer, or retry without an outcome record is unsafe."""
    trace = _trace("upgrade")
    sql = _sql(trace)

    for table_name in CONTROL_PLANE_TABLES:
        assert f"alter table {table_name} force row level security" in sql
        assert "idempotency_key" in _columns(trace.table(table_name))
        assert "idempotency_operation" in _columns(trace.table(table_name))
        assert f"{table_name}_tenant_idempotency_uq" in _unique_constraint_names(trace.table(table_name))
    assert "require_control_plane_enabled_subject" in sql
    assert "is_enabled = true" in sql
    assert "subject_type in ('human', 'system')" in sql


def test_upgrade_authorizes_every_policy_and_trigger_from_safe_complete_context() -> None:
    """Missing/malformed/stale principal or correlation context must fail closed without raw casts."""
    sql = _sql(_trace("upgrade"))

    assert "public.control_plane_current_principal()" in sql
    assert "public.control_plane_current_correlation()" in sql
    assert "public.control_plane_context_authorized()" in sql
    assert "current_setting('app.principal_id', true)" in sql
    assert "current_setting('app.correlation_id', true)" in sql
    assert "new.created_by <> context_principal" in sql
    assert "new.updated_by <> context_principal" in sql
    assert "new.tenant_id <> context_tenant" in sql
    assert "current_setting('app.principal_id', true)::uuid" not in sql
    normalized_sql = re.sub(r"\s+", " ", sql)
    for table_name in CONTROL_PLANE_TABLES:
        policy = re.search(
            rf"create policy {table_name}_tenant_isolation on {table_name} "
            r"using \(\s*tenant_id = public\.control_plane_current_tenant\(\)\s*"
            r"and public\.control_plane_context_authorized\(\)\s*\)",
            normalized_sql,
        )
        assert policy is not None


def test_upgrade_installs_a_non_bypass_runtime_role_and_server_side_principal_verifier() -> None:
    """The application role must not own tables, bypass RLS, or query subject authority directly."""
    sql = _sql(_trace("upgrade"))

    assert "metaplatform_control_plane_app" in sql
    assert "rolsuper = false" in sql
    assert "rolbypassrls = false" in sql
    assert "rolinherit = false" in sql
    assert "public.verify_control_plane_principal" in sql
    assert "security definer" in sql
    assert "set search_path = pg_catalog, public" in sql
    assert "grant select, insert" in sql
    assert "grant execute on function public.verify_control_plane_principal" in sql
    assert "grant update" not in sql
    assert "grant delete" not in sql


def test_upgrade_registers_every_corrected_lifecycle_mapping_without_employee_runtime_state() -> None:
    """Missing a corrected control-plane object, or storing employee/runtime state here, breaks ownership."""
    trace = _trace("upgrade")
    source = REVISION_PATH.read_text(encoding="utf-8")

    for table_name, required_columns in MAPPED_LIFECYCLE_COLUMNS.items():
        assert required_columns <= _columns(trace.table(table_name))
    assert "advance_control_plane_projection_watermark" in source
    assert "employee_assignments" not in trace.create_table_names
    assert "runs" not in trace.create_table_names
    assert "leases" not in trace.create_table_names
    assert "artifacts" not in trace.create_table_names


def test_upgrade_binds_human_identity_rows_and_tenant_domains_to_foundation_roots() -> None:
    """A second tenant root or non-human identity link would violate the foundation boundary."""
    trace = _trace("upgrade")
    source = REVISION_PATH.read_text(encoding="utf-8")

    for table_name in ("user_profiles", "identity_links"):
        assert "platform_subjects.subject_id" in _foreign_key_targets(trace.table(table_name))
    assert "platform_tenants.tenant_id" in _foreign_key_targets(trace.table("tenant_domains"))
    assert "platform_tenants" in source
    assert "tenant_registry" not in source


def test_upgrade_enables_rls_with_only_the_canonical_tenant_guc_and_links_facts_atomically() -> None:
    """Changing the policy GUC or using a mutating audit trigger would break tenant isolation."""
    sql = _sql(_trace("upgrade"))

    for table_name in CONTROL_PLANE_TABLES:
        assert f"alter table {table_name} enable row level security" in sql
        assert f"create policy {table_name}_tenant_isolation" in sql
    assert "control_plane_current_tenant" in sql
    assert "current_setting('app.tenant_id', true)" in sql
    assert "nullif" in sql
    assert "app.current_tenant_id" not in sql
    assert "before insert" in sql  # assigns NEW audit/outbox references before persistence
    assert "after insert" in sql  # effective watermark advancement
    assert "append_control_plane_change" in sql
    assert "before update or delete" in sql
    assert "reject_published_control_plane_mutation" in sql


def test_control_plane_outbox_is_an_immutable_reference_to_foundation_outbox_without_delivery_state() -> None:
    """Adding a payload or dispatch state here would create a competing event authority."""
    call = _trace("upgrade").table("control_plane_outbox")
    columns = _columns(call)
    source = REVISION_PATH.read_text(encoding="utf-8")

    assert "outbox_events.outbox_event_id" in _foreign_key_targets(call)
    assert {"resource_id", "version", "outbox_event_id"} <= columns
    assert {"payload", "dispatcher_status", "retry_count", "replay_state"}.isdisjoint(columns)
    assert "control_plane_outbox (" in source
    assert "'REFERENCED'" in source
    assert "'PENDING'" not in source


def test_append_trigger_supplies_the_reference_schema_and_global_operation_dedupe_key() -> None:
    """The append trigger must execute against every non-null Outbox reference column."""
    sql = _sql(_trace("upgrade"))

    outbox_insert = re.search(r"insert into control_plane_outbox\s*\((?P<columns>[^)]*)\)", sql)
    assert outbox_insert is not None
    columns = outbox_insert.group("columns")
    assert "natural_key" in columns
    assert "idempotency_operation" in columns
    assert "idempotency_key" in columns
    assert "new.idempotency_operation" in sql
    assert "new.idempotency_key" in sql
    assert "control-plane:' || new.idempotency_operation || ':' || new.idempotency_key" in sql


def test_append_trigger_reuses_existing_references_before_retrying_outbox() -> None:
    """A retry must not append a second audit/outbox event before ON CONFLICT can run."""
    sql = _sql(_trace("upgrade"))

    assert "from control_plane_outbox" in sql
    assert "new.idempotency_operation" in sql
    assert "new.idempotency_key" in sql
    assert "if found then" in sql
    assert "new.audit_event_id := recorded_audit_id" in sql
    assert "new.outbox_event_id := recorded_outbox_id" in sql


def test_alembic_environment_uses_disposable_connections_and_one_transaction_per_migration() -> None:
    """Reusing an Alembic connection or merging migration transactions risks leaking database context."""
    source = ALEMBIC_ENV_PATH.read_text(encoding="utf-8")

    assert "poolclass=pool.NullPool" in source
    assert "transaction_per_migration=True" in source


def test_downgrade_removes_only_control_plane_objects_and_preserves_platform_foundation() -> None:
    """A broad downgrade could destroy the tenant root or foundation audit history."""
    trace = _trace("downgrade")
    sql = _sql(trace)
    dropped = {call.args[0] for call in trace.calls if call.name == "drop_table" and isinstance(call.args[0], str)}

    assert dropped == set(CONTROL_PLANE_TABLES)
    assert "drop table if exists platform_tenants" not in sql
    assert "drop table if exists audit_events" not in sql
    assert "drop table if exists outbox_events" not in sql


def test_downgrade_removes_special_triggers_before_dropping_their_tables() -> None:
    """Dropping the table first would make PostgreSQL reject the later trigger cleanup statement."""
    trace = _trace("downgrade")
    rendered = [str(call.args[0]).lower() if call.args else "" for call in trace.calls]

    assert rendered.index("drop trigger if exists control_plane_outbox_immutable_reference on control_plane_outbox;") < rendered.index("control_plane_outbox")
    assert rendered.index("drop trigger if exists projection_revocations_advance_watermark on projection_revocations;") < rendered.index("projection_revocations")


def test_migration_chain_claims_all_and_only_the_control_plane_tables() -> None:
    """A missing or foundation-owned chain claim makes migration ownership ambiguous."""
    chain = json.loads(CHAIN_PATH.read_text(encoding="utf-8"))
    entry = next(item for item in chain["migrations"] if item["revision"] == "0002_control_plane_v1")

    assert set(entry["owned_objects"]) == {f"table:{table_name}" for table_name in CONTROL_PLANE_TABLES}
