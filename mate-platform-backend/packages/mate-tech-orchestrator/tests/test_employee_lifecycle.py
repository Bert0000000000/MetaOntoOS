from __future__ import annotations

from uuid import uuid4

import pytest
import sqlalchemy as sa
from conftest import DIGESTS, EMPLOYEE_A, HUMAN_A, TENANT_A, verified_principal
from sqlalchemy import Engine


def test_published_employee_version_is_immutable_and_old_run_keeps_digest(
    live_engine: Engine, seeded_authority: dict[str, object]
) -> None:
    from mate_platform.employee_control.repository import (
        EmployeeControlRepository,
        PublishedVersionImmutable,
    )
    from mate_platform.employee_control.service import EmployeeControlService
    from mate_tech_orchestrator.runtime.repository import RuntimeRepository

    version = seeded_authority["version"]
    run = seeded_authority["run"]
    with live_engine.begin() as connection:
        principal = verified_principal(connection)
        employees = EmployeeControlService(EmployeeControlRepository(connection))
        with pytest.raises(PublishedVersionImmutable):
            employees.update_version(
                version_id=version.id,
                expected_state_version=version.state_version,
                changes={"model_policy_digest": "f" * 64},
                idempotency_key=f"mutate-{uuid4().hex}",
                principal=principal,
            )
        stored_run = RuntimeRepository(connection).get_run(run.id, principal)

    assert stored_run.employee_version_digest == version.digest


def test_policy_change_creates_new_draft_version_without_mutating_published_version(
    live_engine: Engine, seeded_authority: dict[str, object]
) -> None:
    from mate_platform.employee_control.repository import EmployeeControlRepository
    from mate_platform.employee_control.service import EmployeeControlService

    original = seeded_authority["version"]
    with live_engine.begin() as connection:
        principal = verified_principal(connection)
        employees = EmployeeControlService(EmployeeControlRepository(connection))
        successor = employees.revise_policy(
            published_version_id=original.id,
            model_policy_digest="e" * 64,
            idempotency_key=f"revise-policy-{uuid4().hex}",
            principal=principal,
        )
        unchanged = employees.get_version(original.id, principal)

    assert successor.id != original.id
    assert successor.version_number == original.version_number + 1
    assert successor.state == "DRAFT"
    assert successor.model_policy_digest == "e" * 64
    assert unchanged.digest == original.digest
    assert unchanged.state == "PUBLISHED"


def test_assignment_references_exact_employee_version_digest(
    live_engine: Engine, seeded_authority: dict[str, object]
) -> None:
    from mate_platform.employee_control.repository import EmployeeControlRepository
    from mate_platform.employee_control.service import EmployeeControlService

    instance = seeded_authority["instance"]
    with live_engine.begin() as connection:
        principal = verified_principal(connection)
        service = EmployeeControlService(EmployeeControlRepository(connection))
        with pytest.raises(ValueError, match="employee version"):
            service.create_instance(
                employee_id=f"wrong-digest-{uuid4().hex}",
                employee_subject_id=EMPLOYEE_A,
                employee_version_id=seeded_authority["version"].id,
                employee_version_digest="0" * 64,
                idempotency_key=f"wrong-version-{uuid4().hex}",
                principal=principal,
            )
        assignment = service.get_assignment(
            seeded_authority["assignment"].id, principal
        )

    assert assignment.employee_instance_id == instance.id
    assert assignment.human_subject_id == HUMAN_A
    assert assignment.authorization_digest == DIGESTS["authorization"]


def test_database_trigger_rejects_direct_mutation_of_published_version(
    live_engine: Engine, seeded_authority: dict[str, object]
) -> None:
    version = seeded_authority["version"]
    with (
        pytest.raises(
            sa.exc.DBAPIError, match="published employee versions are immutable"
        ),
        live_engine.begin() as connection,
    ):
        connection.exec_driver_sql(f"SET LOCAL app.tenant_id = '{TENANT_A}'")
        connection.exec_driver_sql(f"SET LOCAL app.principal_id = '{HUMAN_A}'")
        connection.exec_driver_sql(f"SET LOCAL app.correlation_id = '{uuid4()}'")
        connection.exec_driver_sql("SET LOCAL ROLE metaplatform_runtime_app")
        connection.execute(
            sa.text(
                "UPDATE employee_versions SET model_policy_digest = :digest, "
                "updated_by = :actor WHERE id = :id"
            ),
            {"digest": "f" * 64, "actor": HUMAN_A, "id": version.id},
        )


def test_revoked_host_fences_its_existing_lease(
    live_engine: Engine, seeded_authority: dict[str, object]
) -> None:
    from mate_tech_orchestrator.runtime.repository import (
        HostSessionRevoked,
        RuntimeRepository,
    )

    host = seeded_authority["host"]
    lease = seeded_authority["lease"]
    with live_engine.begin() as connection:
        principal = verified_principal(connection)
        repository = RuntimeRepository(connection)
        repository.revoke_host_session(
            host_session_id=host.id,
            idempotency_key=f"revoke-host-{uuid4().hex}",
            principal=principal,
        )
    with live_engine.begin() as connection:
        principal = verified_principal(connection)
        with pytest.raises(HostSessionRevoked):
            RuntimeRepository(connection).assert_current_lease(lease, principal)
