"""TDD contracts for authoritative WorkItem priority and dependency facts."""

from __future__ import annotations

from uuid import uuid4

import mate_kernel.runtime.contracts as runtime_contracts
import pytest
from pydantic import ValidationError


def _dependency(*, item_id: object, session_id: object, prerequisite: object) -> object:
    dependency_type = getattr(runtime_contracts, "WorkItemDependency", None)
    if dependency_type is None:
        pytest.fail("WorkItemDependency contract is not implemented")
    return dependency_type(
        id=uuid4(),
        tenant_id="tenant-a",
        business_session_id=session_id,
        work_item_id=item_id,
        depends_on_work_item_id=prerequisite,
        state="OPEN",
        satisfied=False,
        fact_digest="a" * 64,
    )


def test_work_item_defaults_to_normal_priority_and_orders_dependency_facts() -> None:
    work_item_type = getattr(runtime_contracts, "WorkItem", None)
    if work_item_type is None:
        pytest.fail("WorkItem contract is not importable")
    first = uuid4()
    second = uuid4()
    item_id = uuid4()
    session_id = uuid4()
    item = work_item_type(
        id=item_id,
        tenant_id="tenant-a",
        business_session_id=session_id,
        state="OPEN",
        state_version=0,
        dependencies=(
            _dependency(item_id=item_id, session_id=session_id, prerequisite=second),
            _dependency(item_id=item_id, session_id=session_id, prerequisite=first),
        ),
    )

    assert item.priority == "NORMAL"
    assert tuple(dep.depends_on_work_item_id for dep in item.dependencies) == tuple(
        sorted((first, second), key=str)
    )


def test_work_item_rejects_unknown_priority_and_duplicate_dependencies() -> None:
    work_item_type = getattr(runtime_contracts, "WorkItem", None)
    if work_item_type is None:
        pytest.fail("WorkItem contract is not importable")
    item_id = uuid4()
    session_id = uuid4()
    dependency = _dependency(
        item_id=item_id, session_id=session_id, prerequisite=uuid4()
    )
    with pytest.raises(ValidationError):
        work_item_type(
            id=item_id,
            tenant_id="tenant-a",
            business_session_id=session_id,
            state="OPEN",
            state_version=0,
            priority="CRITICAL",  # type: ignore[arg-type]
        )

    with pytest.raises(ValidationError, match="duplicate"):
        work_item_type(
            id=item_id,
            tenant_id="tenant-a",
            business_session_id=dependency.business_session_id,
            state="OPEN",
            state_version=0,
            dependencies=(dependency, dependency),
        )
