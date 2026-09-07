"""Live PostgreSQL authority fences for immutable SubRun reads.

The module deliberately depends on the shared ``live_engine`` fixture.  It is
therefore explicitly skipped when ``METAPLATFORM_TEST_DATABASE_URL`` is absent,
rather than silently substituting an in-memory authority.
"""

from __future__ import annotations

from datetime import timedelta
from typing import Any
from uuid import uuid4

import pytest
import sqlalchemy as sa
from conftest import (
    EMPLOYEE_A_ALT,
    EMPLOYEE_B,
    HUMAN_A_ALT,
    HUMAN_B,
    TENANT_A,
    TENANT_B,
    verified_principal,
)
from sqlalchemy import Engine


def _request(run: Any, *, employee_id: str, key: str) -> Any:
    from mate_kernel.runtime.contracts import DelegationRequest

    return DelegationRequest(
        employee_id=employee_id,
        employee_version_digest=run.employee_version_digest,
        scopes=frozenset({"orders.read"}),
        budget=10,
        deadline=run.deadline - timedelta(minutes=1),
        idempotency_key=key,
    )


def test_subrun_reads_keep_visible_empty_collection_and_stable_immutable_order(
    live_engine: Engine, seeded_authority: dict[str, object]
) -> None:
    """A visible parent returns empty, then immutable facts ordered by depth/time."""

    from mate_tech_orchestrator.runtime.repository import RuntimeRepository

    run = seeded_authority["run"]
    with live_engine.connect() as connection:
        transaction = connection.begin()
        try:
            principal = verified_principal(connection)
            repository = RuntimeRepository(connection)
            parent = repository.get_run(run.id, principal)

            assert repository.list_subruns(run.id, principal) == ()
            first = repository.create_subrun(
                parent,
                _request(run, employee_id="delegated-reader-one", key="subrun-read-1"),
                principal,
            )
            repository.create_subrun(
                parent,
                _request(run, employee_id="delegated-reader-two", key="subrun-read-2"),
                principal,
            )

            assert repository.get_subrun(run.id, first.id, principal) == first
            expected_order = tuple(
                (
                    int(row["delegation_depth"]),
                    row["created_at"],
                    str(row["id"]),
                )
                for row in connection.execute(
                    sa.text(
                        "SELECT id, delegation_depth, created_at FROM sub_runs "
                        "WHERE tenant_id = :tenant_id AND parent_run_id = :run_id "
                        "ORDER BY delegation_depth ASC, created_at ASC, id ASC"
                    ),
                    {"tenant_id": run.tenant_id, "run_id": run.id},
                ).mappings()
            )
            sort_key_by_id = {
                item_id: (depth, created_at, item_id)
                for depth, created_at, item_id in expected_order
            }
            first_read = repository.list_subruns(run.id, principal)
            second_read = repository.list_subruns(run.id, principal)

            assert tuple(sort_key_by_id[str(subrun.id)] for subrun in first_read) == (
                expected_order
            )
            assert second_read == first_read
        finally:
            transaction.rollback()


def test_subrun_item_hides_a_fact_when_the_requested_parent_does_not_own_it(
    live_engine: Engine, seeded_authority: dict[str, object]
) -> None:
    """A SubRun cannot be read through a different parent Run identifier."""

    from mate_tech_orchestrator.runtime.repository import (
        RuntimeRepository,
        RuntimeResourceNotFound,
    )

    run = seeded_authority["run"]
    with live_engine.connect() as connection:
        transaction = connection.begin()
        try:
            principal = verified_principal(connection)
            repository = RuntimeRepository(connection)
            subrun = repository.create_subrun(
                repository.get_run(run.id, principal),
                _request(run, employee_id="delegated-parent-fence", key="subrun-parent-fence"),
                principal,
            )

            with pytest.raises(RuntimeResourceNotFound, match="not visible"):
                repository.get_subrun(uuid4(), subrun.id, principal)
        finally:
            transaction.rollback()


@pytest.mark.parametrize(
    ("overrides", "watermark_key"),
    [
        ({"tenant_id": TENANT_B, "human_id": HUMAN_B, "employee_id": EMPLOYEE_B}, None),
        ({"human_id": HUMAN_A_ALT}, None),
        ({"employee_id": EMPLOYEE_A_ALT}, None),
        ({"authorization_digest": "f" * 64}, None),
        ({"policy_watermark": "14"}, "runtime.authorization"),
        ({"relationship_watermark": "14"}, "runtime.relationship"),
        ({"revocation_watermark": "14"}, "runtime.revocation"),
    ],
)
def test_subrun_reads_fail_closed_for_every_parent_run_authority_pin(
    live_engine: Engine,
    seeded_authority: dict[str, object],
    overrides: dict[str, object],
    watermark_key: str | None,
) -> None:
    """Tenant, dual subjects, authorization and all watermarks re-authorize reads."""

    from mate_tech_orchestrator.runtime.repository import (
        RuntimeRepository,
        RuntimeResourceNotFound,
    )

    run = seeded_authority["run"]
    with live_engine.connect() as connection:
        transaction = connection.begin()
        try:
            principal = verified_principal(connection)
            repository = RuntimeRepository(connection)
            subrun = repository.create_subrun(
                repository.get_run(run.id, principal),
                _request(run, employee_id="delegated-authority-fence", key="subrun-authority-fence"),
                principal,
            )
            if watermark_key is not None:
                connection.execute(
                    sa.text(
                        "UPDATE policy_watermarks SET watermark_value = 14 "
                        "WHERE tenant_id = :tenant_id AND policy_key = :policy_key"
                    ),
                    {"tenant_id": TENANT_A, "policy_key": watermark_key},
                )
            mismatched = verified_principal(connection, **overrides)

            with pytest.raises(RuntimeResourceNotFound, match="not visible"):
                repository.get_subrun(run.id, subrun.id, mismatched)
            with pytest.raises(RuntimeResourceNotFound, match="not visible"):
                repository.list_subruns(run.id, mismatched)
        finally:
            transaction.rollback()
