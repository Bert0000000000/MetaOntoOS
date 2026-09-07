"""Static and SQL-shape contracts for the Runtime WorkItem authority migration."""

from __future__ import annotations

import importlib.util
import json
from pathlib import Path
from typing import Any

BACKEND_ROOT = Path(__file__).resolve().parents[2]
PROJECT_ROOT = BACKEND_ROOT.parent
REVISION_PATH = (
    BACKEND_ROOT
    / "alembic"
    / "versions"
    / "0017_runtime_work_item_priority_dependency_v1.py"
)
CHAIN_PATH = PROJECT_ROOT / "acceptance" / "release" / "v1" / "migration-chain.yaml"


class _Recorder:
    def __init__(self) -> None:
        self.calls: list[tuple[str, tuple[Any, ...], dict[str, Any]]] = []

    def _record(self, name: str, *args: Any, **kwargs: Any) -> None:
        self.calls.append((name, args, kwargs))

    def __getattr__(self, name: str) -> Any:
        def record(*args: Any, **kwargs: Any) -> None:
            self._record(name, *args, **kwargs)

        return record

    @property
    def sql(self) -> str:
        return " ".join(
            str(args[0])
            for name, args, _ in self.calls
            if name == "execute" and args
        ).lower()


def _module() -> Any:
    assert REVISION_PATH.exists(), "0017 migration must be created"
    spec = importlib.util.spec_from_file_location(
        "migration_0017_runtime_work_item_priority_dependency_v1", REVISION_PATH
    )
    assert spec is not None and spec.loader is not None
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def _trace(method: str) -> _Recorder:
    module = _module()
    recorder = _Recorder()
    original_op = module.op
    try:
        module.op = recorder
        getattr(module, method)()
    finally:
        module.op = original_op
    return recorder


def test_revision_is_single_head_after_0016() -> None:
    module = _module()
    assert module.revision == "0017_runtime_work_item_priority_dependency_v1"
    assert module.down_revision == "0016_control_plane_outbox_retry_v1"
    chain = json.loads(CHAIN_PATH.read_text(encoding="utf-8"))
    assert chain["single_head"] == module.revision
    entry = next(item for item in chain["migrations"] if item["revision"] == module.revision)
    assert entry["down_revision"] == module.down_revision
    assert "table:work_item_dependencies" in entry["owned_objects"]
    assert "column:work_items.priority" in entry["owned_objects"]


def test_upgrade_adds_normal_priority_without_rewriting_0003() -> None:
    trace = _trace("upgrade")
    source = REVISION_PATH.read_text(encoding="utf-8")
    assert "0003_runtime_employee_artifact_core_v1" not in source
    assert "create type public.work_item_priority" in trace.sql
    assert "add column if not exists priority" in trace.sql
    assert "'normal'" in trace.sql
    assert "alter column priority set default 'normal'" in trace.sql


def test_upgrade_creates_tenant_and_session_owned_dependency_edges() -> None:
    trace = _trace("upgrade")
    assert "create table if not exists public.work_item_dependencies" in trace.sql
    assert {
        "id",
        "tenant_id",
        "business_session_id",
        "work_item_id",
        "depends_on_work_item_id",
        "created_by",
        "created_at",
        "fact_digest",
    } <= {
        column
        for column in (
            "id",
            "tenant_id",
            "business_session_id",
            "work_item_id",
            "depends_on_work_item_id",
            "created_by",
            "created_at",
            "fact_digest",
        )
        if column in trace.sql
    }
    assert "work_item_dependencies_edge_uq" in trace.sql
    assert "work_item_dependencies_no_self_edge" in trace.sql
    assert "runtime_validate_work_item_dependency" in trace.sql
    assert "references public.work_items (tenant_id, business_session_id, id)" in trace.sql


def test_upgrade_rejects_duplicate_self_cross_tenant_cross_session_and_cycles() -> None:
    sql = _trace("upgrade").sql
    assert "unique (tenant_id, work_item_id, depends_on_work_item_id)" in sql
    assert "new.work_item_id = new.depends_on_work_item_id" in sql
    assert "new.tenant_id" in sql
    assert "new.business_session_id" in sql
    assert "with recursive reachable" in sql
    assert "runtime dependency cycle detected" in sql
    assert "business session must be open" in sql
    assert "work item dependency ownership mismatch" in sql


def test_upgrade_rejects_creator_from_a_different_tenant() -> None:
    sql = _trace("upgrade").sql
    assert "work item dependency creator ownership mismatch" in sql
    assert "from public.platform_subjects" in sql
    assert "creator.tenant_id = new.tenant_id" in sql
    assert "creator.subject_id = new.created_by" in sql


def test_downgrade_is_quiescence_fenced_and_removes_only_0017_objects() -> None:
    trace = _trace("downgrade")
    sql = trace.sql
    assert "0017 downgrade refused" in sql
    assert "from public.work_item_dependencies" in sql
    assert "from public.work_items" in sql
    assert "drop table if exists public.work_item_dependencies" in sql
    assert "drop column if exists priority" in sql
    assert "drop type if exists public.work_item_priority" in sql
    assert "drop table if exists business_sessions" not in sql
    assert "drop table if exists work_items" not in sql


def test_replay_is_idempotent_and_does_not_use_runtime_ddl_or_memory_authority() -> None:
    source = REVISION_PATH.read_text(encoding="utf-8").lower()
    sql = _trace("upgrade").sql
    assert "if not exists" in sql
    assert "create_all" not in source
    assert "insert into" not in source
    assert "in-memory" not in source
