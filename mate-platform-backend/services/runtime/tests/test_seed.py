from __future__ import annotations

import sys
from pathlib import Path
from uuid import UUID

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from seed import _existing_seed_runtime


class _Result:
    def __init__(self, row: dict[str, object] | None) -> None:
        self._row = row

    def mappings(self) -> _Result:
        return self

    def one_or_none(self) -> dict[str, object] | None:
        return self._row


class _Connection:
    def __init__(self, row: dict[str, object] | None) -> None:
        self.row = row
        self.parameters: dict[str, object] | None = None

    def execute(self, _statement: object, parameters: dict[str, object]) -> _Result:
        self.parameters = parameters
        return _Result(self.row)


def test_existing_seed_runtime_returns_persisted_run_and_host_pair() -> None:
    run_id = UUID("10000000-0000-0000-0000-000000000201")
    host_id = UUID("10000000-0000-0000-0000-000000000202")
    work_item_id = UUID("10000000-0000-0000-0000-000000000203")
    connection = _Connection(
        {"run_id": run_id, "host_session_id": host_id, "work_item_id": work_item_id}
    )

    assert _existing_seed_runtime(connection, suffix="sprint12-disposable") == (
        run_id,
        host_id,
        work_item_id,
    )
    assert connection.parameters == {
        "tenant_id": UUID("10000000-0000-0000-0000-000000000001"),
        "run_key": "run-sprint12-disposable",
        "host_key": "host-sprint12-disposable",
    }


def test_existing_seed_runtime_returns_none_for_a_fresh_database() -> None:
    assert _existing_seed_runtime(
        _Connection(None), suffix="sprint12-disposable"
    ) is None
