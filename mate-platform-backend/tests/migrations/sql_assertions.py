"""Helpers to trace migration operations without a live PostgreSQL backend."""

from __future__ import annotations

import importlib.util
from dataclasses import dataclass
from pathlib import Path
from typing import Any

import sqlalchemy as sa


@dataclass(frozen=True)
class RecordedCall:
    name: str
    args: tuple[Any, ...]
    kwargs: dict[str, Any]


class MigrationCallRecorder:
    """Record Alembic operations for migration assertions."""

    def __init__(self) -> None:
        self.calls: list[RecordedCall] = []

    def _record(self, name: str, *args: object, **kwargs: object) -> None:
        normalized = RecordedCall(name=name, args=args, kwargs=dict(kwargs))
        self.calls.append(normalized)

    def create_table(self, *args: object, **kwargs: object) -> None:
        self._record("create_table", *args, **kwargs)

    def drop_table(self, *args: object, **kwargs: object) -> None:
        self._record("drop_table", *args, **kwargs)

    def execute(self, *args: object, **kwargs: object) -> None:
        self._record("execute", *args, **kwargs)

    def create_index(self, *args: object, **kwargs: object) -> None:
        self._record("create_index", *args, **kwargs)

    def create_check_constraint(self, *args: object, **kwargs: object) -> None:
        self._record("create_check_constraint", *args, **kwargs)

    def drop_constraint(self, *args: object, **kwargs: object) -> None:
        self._record("drop_constraint", *args, **kwargs)

    def create_unique_constraint(self, *args: object, **kwargs: object) -> None:
        self._record("create_unique_constraint", *args, **kwargs)

    def _get_create_table_calls(self) -> list[RecordedCall]:
        return [call for call in self.calls if call.name == "create_table"]

    @property
    def create_table_names(self) -> set[str]:
        names = []
        for call in self._get_create_table_calls():
            table_name = call.args[0] if call.args else None
            if isinstance(table_name, str):
                names.append(table_name)
        return set(names)

    def get_create_table_call(self, table_name: str) -> RecordedCall:
        for call in self._get_create_table_calls():
            if call.args and call.args[0] == table_name:
                return call
        msg = f"Missing create_table call for {table_name!r}"
        raise AssertionError(msg)


def load_revision_module(project_root: Path):
    """Load the migration module directly from its path."""

    revision_file = project_root / "mate-platform-backend" / "alembic" / "versions" / "0001_platform_foundation.py"
    module_name = "migration_0001_platform_foundation"
    spec = importlib.util.spec_from_file_location(module_name, revision_file)
    if spec is None or spec.loader is None:
        raise FileNotFoundError(str(revision_file))
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def capture_upgrade_calls(project_root: Path) -> MigrationCallRecorder:
    """Execute migration upgrade through a recorder and return operation trace."""

    module = load_revision_module(project_root)
    recorder = MigrationCallRecorder()
    original_op = module.op
    try:
        module.op = recorder
        module.upgrade()
    finally:
        module.op = original_op
    return recorder


def capture_downgrade_calls(project_root: Path) -> MigrationCallRecorder:
    """Execute migration downgrade through a recorder and return operation trace."""

    module = load_revision_module(project_root)
    recorder = MigrationCallRecorder()
    original_op = module.op
    try:
        module.op = recorder
        module.downgrade()
    finally:
        module.op = original_op
    return recorder


def statement_text(value: object) -> str:
    """Normalize execute payloads to SQL text."""

    if isinstance(value, str):
        return value
    if isinstance(value, sa.sql.elements.TextClause):
        return str(value.text)
    return str(value)


def execute_statements(trace: MigrationCallRecorder) -> list[str]:
    """Return normalized execute statements."""

    return [statement_text(call.args[0]) for call in trace.calls if call.name == "execute" and call.args]
