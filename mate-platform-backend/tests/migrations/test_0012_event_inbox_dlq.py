"""Static migration contracts for durable event delivery state."""

from __future__ import annotations

import importlib.util
from pathlib import Path

from .sql_assertions import MigrationCallRecorder, execute_statements

PROJECT_ROOT = Path(__file__).resolve().parents[3]
REVISION_PATH = PROJECT_ROOT / "mate-platform-backend" / "alembic" / "versions" / "0012_event_inbox_dlq_v1.py"


def _module():
    spec = importlib.util.spec_from_file_location("migration_0012_event_inbox_dlq", REVISION_PATH)
    assert spec is not None and spec.loader is not None
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def _upgrade_trace() -> MigrationCallRecorder:
    module = _module()
    recorder = MigrationCallRecorder()
    original = module.op
    try:
        module.op = recorder
        module.upgrade()
    finally:
        module.op = original
    return recorder


def test_0012_has_single_registered_parent_and_all_durable_tables() -> None:
    module = _module()
    assert module.revision == "0012_event_inbox_dlq_v1"
    assert module.down_revision == "0011_ontology_operations_v1"
    trace = _upgrade_trace()
    assert trace.create_table_names == {
        "event_outbox_claims",
        "event_inbox",
        "event_consumer_cursors",
        "event_dead_letter_queue",
        "event_replay_attempts",
    }


def test_0012_has_tenant_rls_and_monotonic_or_immutable_guards() -> None:
    statements = "\n".join(execute_statements(_upgrade_trace())).lower()
    assert "force row level security" in statements
    assert "current_setting('app.tenant_id'" in statements
    assert "event_cursor_monotonic_guard" in statements
    assert "event_inbox_identity_guard" in statements
    assert "event_replay_attempt_immutable_guard" in statements


def test_0012_downgrade_drops_only_its_objects() -> None:
    module = _module()
    recorder = MigrationCallRecorder()
    original = module.op
    try:
        module.op = recorder
        module.downgrade()
    finally:
        module.op = original
    dropped = [call.args[0] for call in recorder.calls if call.name == "drop_table"]
    assert dropped == [
        "event_replay_attempts",
        "event_dead_letter_queue",
        "event_consumer_cursors",
        "event_inbox",
        "event_outbox_claims",
    ]
