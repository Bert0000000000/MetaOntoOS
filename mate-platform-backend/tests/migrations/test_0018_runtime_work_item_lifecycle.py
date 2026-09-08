"""RED migration and contract checks for the WorkItem retire command ledger.

These checks deliberately describe the 0018 contract before its migration exists.
They are the first failing tests for REQ-M02-WORKITEM-RETIRE; implementation is
expected to make them pass without changing the 0003 WorkItem authority or the
immutable 0017 dependency facts.
"""

from __future__ import annotations

import importlib.util
import json
from pathlib import Path
from typing import Any

from .sql_assertions import MigrationCallRecorder, statement_text

PROJECT_ROOT = Path(__file__).resolve().parents[3]
REVISION_PATH = (
    PROJECT_ROOT
    / "mate-platform-backend"
    / "alembic"
    / "versions"
    / "0018_runtime_work_item_lifecycle_v1.py"
)
CHAIN_PATH = PROJECT_ROOT / "acceptance" / "release" / "v1" / "migration-chain.yaml"
REVISION = "0018_runtime_work_item_lifecycle_v1"
PARENT_REVISION = "0017_runtime_work_item_priority_dependency_v1"


def _module() -> Any:
    assert REVISION_PATH.exists(), (
        "0018 migration must be created after the RED contract tests: "
        f"{REVISION_PATH}"
    )
    spec = importlib.util.spec_from_file_location("migration_0018_runtime_work_item_lifecycle", REVISION_PATH)
    assert spec is not None and spec.loader is not None
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def _upgrade_trace() -> MigrationCallRecorder:
    module = _module()
    recorder = MigrationCallRecorder()
    original_op = module.op
    try:
        module.op = recorder
        module.upgrade()
    finally:
        module.op = original_op
    return recorder


def _downgrade_trace() -> MigrationCallRecorder:
    module = _module()
    recorder = MigrationCallRecorder()
    original_op = module.op
    try:
        module.op = recorder
        module.downgrade()
    finally:
        module.op = original_op
    return recorder


def _trace_text(trace: MigrationCallRecorder) -> str:
    """Render operation arguments and SQL for implementation-neutral checks."""

    values: list[str] = []
    for call in trace.calls:
        values.extend(statement_text(argument) for argument in call.args)
    return "\n".join(values).lower()


def test_0018_is_the_single_head_after_0017_and_is_registered() -> None:
    module = _module()
    chain = json.loads(CHAIN_PATH.read_text(encoding="utf-8"))

    assert module.revision == REVISION
    assert module.down_revision == PARENT_REVISION
    assert chain["single_head"] == REVISION
    entry = next(item for item in chain["migrations"] if item["revision"] == REVISION)
    assert entry["down_revision"] == PARENT_REVISION
    assert entry["owner_story"] == "STORY-1.2-01"
    assert entry["pi"] == "PI-1"
    assert "table:work_item_lifecycle_commands" in entry["owned_objects"]


def test_0018_creates_the_tenant_scoped_append_only_command_fact() -> None:
    trace = _upgrade_trace()
    text = _trace_text(trace)

    assert "create table if not exists public.work_item_lifecycle_commands" in text
    for column in (
        "tenant_id",
        "business_session_id",
        "work_item_id",
        "action",
        "command_digest",
        "idempotency_key",
        "expected_state_version",
        "result_state_version",
        "result_state",
        "impact_report_digest",
        "human_subject_id",
        "employee_subject_id",
        "policy_watermark",
        "relationship_watermark",
        "revocation_watermark",
        "result_fact_digest",
        "created_at",
    ):
        assert column in text, f"lifecycle command ledger is missing {column}"

    assert "reject_work_item_lifecycle_command_mutation" in text
    assert "before update or delete" in text
    assert "work_item_lifecycle_commands" in text
    assert "force row level security" in text


def test_0018_binds_command_and_actor_to_the_same_tenant_work_item_session() -> None:
    text = _trace_text(_upgrade_trace())

    assert (
        "foreign key (tenant_id, business_session_id, work_item_id)" in text
        and "references public.work_items (tenant_id, business_session_id, id)" in text
    )
    assert "tenant_id, business_session_id" in text
    assert "human_subject_id" in text and "employee_subject_id" in text
    assert "runtime_current_tenant()" in text
    assert "business session" in text
    assert "ownership" in text or "tenant" in text


def test_0018_insert_guard_revalidates_current_dual_subject_and_watermarks() -> None:
    text = _trace_text(_upgrade_trace())

    assert "verify_runtime_dual_subject" in text
    assert "new.human_subject_id is distinct from public.runtime_current_principal()" in text
    assert "employee_assignments" in text
    assert "runtime_assignment_authority_current" in text
    assert "assignment.policy_watermark = new.policy_watermark" in text
    assert "assignment.relationship_watermark = new.relationship_watermark" in text
    assert "assignment.revocation_watermark = new.revocation_watermark" in text


def test_0018_enforces_idempotency_uniqueness_and_command_content_replay() -> None:
    text = _trace_text(_upgrade_trace())

    assert (
        "unique (tenant_id, work_item_id, idempotency_key)" in text
        or "work_item_lifecycle_commands_idempotency_uq" in text
    )
    assert (
        "unique (tenant_id, command_digest)" in text
        or "work_item_lifecycle_commands_command_digest_uq" in text
    )
    assert "idempotency" in text
    assert "command_digest" in text
    assert "replay" in text or "conflict" in text
    assert "result_fact_digest" in text


def test_0018_closes_action_state_and_impact_report_contract() -> None:
    text = _trace_text(_upgrade_trace())

    assert "action in ('cancel', 'close', 'archive')" in text
    assert "cancel" in text and "close" in text and "archive" in text
    assert "impact_report_digest" in text
    assert "^[a-f0-9]{64}$" in text
    for state in ("open", "blocked", "cancelled", "closed", "archived"):
        assert state in text, f"state matrix omits {state}"
    assert "expected_state_version" in text
    assert "result_state_version" in text
    assert "result_state_version = expected_state_version + 1" in text


def test_0018_downgrade_is_fenced_and_does_not_mutate_0017_facts() -> None:
    text = _trace_text(_downgrade_trace())

    assert "0018 downgrade refused" in text
    assert "from public.work_item_lifecycle_commands" in text
    assert "drop table if exists public.work_item_lifecycle_commands" in text
    assert "drop table if exists public.work_item_dependencies" not in text
    assert "drop column if exists priority" not in text
    assert "if exists (select 1 from public.work_item_lifecycle_commands" in text


def test_0018_rollback_uses_a_dedicated_archive_and_preserves_0017_seam() -> None:
    upgrade_text = _trace_text(_upgrade_trace())
    downgrade_text = _trace_text(_downgrade_trace())

    assert "runtime_record_work_item_lifecycle_rollback_attestation" in upgrade_text
    assert "runtime_assert_work_item_lifecycle_rollback_attestation" in upgrade_text
    assert "runtime_consume_work_item_lifecycle_rollback_attestation" in upgrade_text
    assert "work_item_lifecycle_rollback_attestations" in upgrade_text
    assert "work_item_lifecycle_rollback_receipts" in upgrade_text
    assert "alter table public.maintenance_rollback_attestations" not in upgrade_text
    assert "alter table public.maintenance_rollback_attestation_receipts" not in upgrade_text
    assert "0018_runtime_work_item_lifecycle_v1" in upgrade_text
    assert "0017_runtime_work_item_priority_dependency_v1" in upgrade_text
    assert "runtime_consume_work_item_lifecycle_rollback_attestation" in downgrade_text
    assert "0018 rollback requires deployment-signed maintenance attestation" in upgrade_text
    assert "drop function if exists public.runtime_consume_work_item_lifecycle_rollback_attestation" in downgrade_text


def test_0018_chain_entry_records_replay_and_rollback_contract() -> None:
    chain = json.loads(CHAIN_PATH.read_text(encoding="utf-8"))
    entry = next(item for item in chain["migrations"] if item["revision"] == REVISION)

    assert "replay" in entry and "idempotent" in entry["replay"].lower()
    assert entry.get("rollback")
    assert "evidence_slots" in entry
    assert entry["evidence_slots"] == ["Cloud", "Connected Private", "Disconnected Cell"]
