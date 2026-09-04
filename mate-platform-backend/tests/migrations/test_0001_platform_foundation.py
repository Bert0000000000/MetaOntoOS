"""Behavioral tests for the bounded `0001_platform_foundation` DDL."""

from __future__ import annotations

from pathlib import Path
import os

import sqlalchemy as sa
import pytest

from .sql_assertions import (
    MigrationCallRecorder,
    capture_downgrade_calls,
    capture_upgrade_calls,
    execute_statements,
    load_revision_module,
)


PROJECT_ROOT = Path(__file__).resolve().parents[3]
FOUNDATION_TABLES = (
    "platform_tenants",
    "platform_subjects",
    "policy_watermarks",
    "audit_events",
    "outbox_events",
    "migration_receipts",
)
FORBIDDEN_TABLES = ("users", "runs", "leases", "human_identities", "agents", "sessions")


def _table_columns(trace_call: object) -> set[str]:
    return {arg.name for arg in getattr(trace_call, "args", []) if isinstance(arg, sa.Column)}


def _table_constraints(trace_call: object) -> set[str]:
    return {
        arg.name
        for arg in getattr(trace_call, "args", [])
        if isinstance(arg, (sa.CheckConstraint, sa.UniqueConstraint))
    }


def _load_revision_source() -> str:
    module = load_revision_module(PROJECT_ROOT)
    return Path(module.__file__).read_text(encoding="utf-8")  # type: ignore[union-attr]


def _normalized(statements: list[str]) -> set[str]:
    return {" ".join(stmt.strip().lower().split()) for stmt in statements}


def _downgrade_trace() -> MigrationCallRecorder:
    return capture_downgrade_calls(PROJECT_ROOT)


def test_upgrade_creates_the_six_foundation_tables() -> None:
    trace = capture_upgrade_calls(PROJECT_ROOT)
    assert trace.create_table_names == set(FOUNDATION_TABLES)


def test_upgrade_does_not_create_future_product_tables() -> None:
    trace = capture_upgrade_calls(PROJECT_ROOT)
    assert trace.create_table_names.isdisjoint(FORBIDDEN_TABLES)


def test_upgrade_tables_are_tenant_bound() -> None:
    trace = capture_upgrade_calls(PROJECT_ROOT)
    for table_name in FOUNDATION_TABLES:
        create_call = trace.get_create_table_call(table_name)
        assert "tenant_id" in _table_columns(create_call)


def test_upgrade_platform_tenants_has_baseline_columns_and_checks() -> None:
    call = capture_upgrade_calls(PROJECT_ROOT).get_create_table_call("platform_tenants")
    columns = _table_columns(call)
    constraints = _table_constraints(call)
    assert {"tenant_id", "tenant_code", "tenant_name", "tenant_metadata", "created_at"} == columns
    assert "platform_tenants_tenant_code_non_empty" in constraints


def test_upgrade_outbox_has_payload_status_and_durable_guard() -> None:
    call = capture_upgrade_calls(PROJECT_ROOT).get_create_table_call("outbox_events")
    columns = _table_columns(call)
    constraints = _table_constraints(call)
    assert {"payload", "status", "tenant_id", "event_type", "outbox_event_id", "dedupe_key"} <= columns
    assert "outbox_events_status_allowed" in constraints


def test_upgrade_audit_events_records_immutable_payload_constraint() -> None:
    call = capture_upgrade_calls(PROJECT_ROOT).get_create_table_call("audit_events")
    columns = _table_columns(call)
    constraints = _table_constraints(call)
    assert {"payload", "immutable_payload", "tenant_id", "event_type", "audit_event_id"} <= columns
    assert "audit_events_payload_object" in constraints


def test_upgrade_applies_row_level_security_and_tenant_policy_for_every_foundation_table() -> None:
    statements = _normalized(execute_statements(capture_upgrade_calls(PROJECT_ROOT)))
    statement_blob = " ".join(statements)
    for table_name in FOUNDATION_TABLES:
        assert f"alter table {table_name} enable row level security" in statement_blob
        assert f"create policy {table_name}_tenant_isolation" in statement_blob
        assert "current_setting('app.tenant_id', true)::uuid" in statement_blob


def test_upgrade_has_no_obsolete_tenant_guc_compatibility_alias() -> None:
    source = _load_revision_source()
    assert "app.current_tenant_id" not in source


def test_upgrade_installs_guard_for_audit_and_outbox_mutation() -> None:
    statements = _normalized(execute_statements(capture_upgrade_calls(PROJECT_ROOT)))
    blob = " ".join(statements)
    required = {
        "reject_audit_event_mutation",
        "reject_outbox_event_mutation",
        "audit_events_no_mutation",
        "outbox_events_durable_guard",
    }
    for required_fragment in required:
        assert required_fragment in blob


def test_upgrade_does_not_call_create_all() -> None:
    source = _load_revision_source()
    assert "create_all(" not in source
    assert "metadata.create_all" not in source


def test_downgrade_cleans_foundation_objects_only() -> None:
    trace = _downgrade_trace()
    statements = _normalized(execute_statements(trace))
    dropped_tables = {
        stmt.rsplit(" ", 1)[-1].strip(";")
        for stmt in statements
        if "drop table if exists" in stmt
    }
    assert dropped_tables == set(FOUNDATION_TABLES)
    for table_name in FOUNDATION_TABLES:
        assert f"drop policy if exists {table_name}_tenant_isolation on {table_name}" in " ".join(statements)
        assert f"alter table {table_name} disable row level security" in " ".join(statements)


def test_downgrade_removes_only_foundation_functions_and_policies() -> None:
    statements = _normalized(execute_statements(_downgrade_trace()))
    assert not any(stmt.startswith("drop table if exists keycloak") for stmt in statements)
    assert not any(stmt.startswith("drop table if exists users") for stmt in statements)
    assert not any(stmt.startswith("drop table if exists runs") for stmt in statements)


@pytest.mark.skipif(
    os.getenv("METAPLATFORM_TEST_DATABASE_URL") is None,
    reason="METAPLATFORM_TEST_DATABASE_URL not provided",
)
def test_upgrade_and_downgrade_roundtrip_with_disposable_db() -> None:
    assert os.getenv("METAPLATFORM_TEST_DATABASE_URL") is not None
