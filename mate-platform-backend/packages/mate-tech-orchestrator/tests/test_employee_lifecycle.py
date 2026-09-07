from __future__ import annotations

from uuid import uuid4

import pytest
import sqlalchemy as sa
from conftest import (
    DIGESTS,
    EMPLOYEE_A,
    EMPLOYEE_B,
    HUMAN_A,
    HUMAN_B,
    TENANT_A,
    TENANT_B,
    verified_principal,
)
from sqlalchemy import Engine


def test_current_assignment_accepts_bound_context_and_rejects_legacy_context(
    live_engine: Engine, employee_authority: dict[str, object]
) -> None:
    from mate_kernel.control_plane.contracts import (
        BoundUserContextProjection,
        UserContextProjection,
        canonical_digest,
    )
    from mate_platform.employee_control.repository import EmployeeControlRepository

    control_plane = employee_authority["control_plane"]
    projection = control_plane["projection"]
    assignment = employee_authority["assignment"]
    assert isinstance(projection, BoundUserContextProjection)
    with live_engine.begin() as connection:
        principal = verified_principal(connection)
        repository = EmployeeControlRepository(connection)
        persisted = repository.get_assignment(assignment.id, principal)
        assert persisted.user_context_projection_digest == projection.digest
        historical_payload = {
            key: value
            for key, value in projection.payload().items()
            if key
            not in {
                "host_instance_id",
                "policy_watermark",
                "relationship_watermark",
                "revocation_watermark",
                "config_watermark",
            }
        }
        historical_payload["schema_version"] = "1.0"
        legacy = UserContextProjection.model_validate(
            {
                **historical_payload,
                "digest": canonical_digest(historical_payload),
            }
        )
        with pytest.raises(TypeError, match="BoundUserContextProjection"):
            repository.assign(
                assignment_key="legacy-rejected",
                employee_instance_id=employee_authority["instance"].id,
                user_context_projection=legacy,
                delegation_grant_id=control_plane["delegation_grant_id"],
                delegation_grant_digest=control_plane["delegation_grant_digest"],
                relationship_fact_id=control_plane["relationship_fact_id"],
                relationship_fact_digest=control_plane["relationship_fact_digest"],
                idempotency_key="legacy-rejected",
                principal=principal,
            )


def test_employee_definition_write_is_tenant_bound_and_emits_committed_outbox_event(
    live_engine: Engine,
) -> None:
    """The SQL trigger is the event producer; API code never fakes an event."""
    from mate_platform.employee_control.repository import EmployeeControlRepository

    definition_key = f"api-outbox-{uuid4().hex}"
    with live_engine.begin() as connection:
        principal = verified_principal(connection)
        definition = EmployeeControlRepository(connection).create_definition(
            definition_key=definition_key,
            name="API outbox employee",
            idempotency_key=f"api-outbox-create-{uuid4().hex}",
            principal=principal,
        )
        event = connection.execute(
            sa.text(
                "SELECT runtime_event.tenant_id, runtime_event.resource_table, "
                "runtime_event.resource_id, outbox.event_type, "
                "outbox.payload->>'correlation_id' AS correlation_id "
                "FROM runtime_outbox runtime_event "
                "JOIN outbox_events outbox ON outbox.outbox_event_id = runtime_event.outbox_event_id "
                "WHERE runtime_event.tenant_id = :tenant_id "
                "AND runtime_event.resource_table = 'employee_definitions' "
                "AND runtime_event.resource_id = :resource_id"
            ),
            {"tenant_id": TENANT_A, "resource_id": definition.id},
        ).mappings().one()

    assert event["tenant_id"] == TENANT_A
    assert event["resource_table"] == "employee_definitions"
    assert event["resource_id"] == definition.id
    assert event["event_type"] == "employee.authority.changed.v1"
    assert event["correlation_id"] == str(principal.correlation_id)


def test_employee_version_cannot_be_read_through_another_tenant(
    live_engine: Engine, seeded_authority: dict[str, object]
) -> None:
    from mate_platform.employee_control.repository import (
        EmployeeControlRepository,
        EmployeeResourceNotFound,
    )

    with live_engine.begin() as connection:
        principal_b = verified_principal(
            connection,
            tenant_id=TENANT_B,
            human_id=HUMAN_B,
            employee_id=EMPLOYEE_B,
        )
        with pytest.raises(EmployeeResourceNotFound):
            EmployeeControlRepository(connection).get_version(
                seeded_authority["version"].id, principal_b
            )


def test_draft_version_updates_are_append_only_and_old_keys_replay_original_facts(
    live_engine: Engine, seeded_authority: dict[str, object]
) -> None:
    from mate_platform.employee_control.repository import EmployeeControlRepository

    definition = seeded_authority["definition"]
    package = seeded_authority["package"]
    with live_engine.begin() as connection:
        principal = verified_principal(connection)
        repository = EmployeeControlRepository(connection)
        suffix = uuid4().hex
        version_number = int(
            connection.scalar(
                sa.text(
                    "SELECT COALESCE(max(version_number), 0) + 1 "
                    "FROM employee_versions WHERE tenant_id = :tenant_id "
                    "AND employee_definition_id = :definition_id"
                ),
                {"tenant_id": TENANT_A, "definition_id": definition.id},
            )
        )
        created = repository.create_version(
            definition_id=definition.id,
            version_number=version_number,
            capabilities=frozenset({"orders.read"}),
            package_digest=package.digest,
            model_policy_digest="a" * 64,
            knowledge_policy_digest="b" * 64,
            memory_policy_digest="c" * 64,
            capability_catalog_digest="d" * 64,
            idempotency_key=f"append-create-{suffix}",
            principal=principal,
        )
        update_a_key = f"append-update-a-{suffix}"
        updated_a = repository.update_version(
            version_id=created.id,
            expected_state_version=0,
            changes={"model_policy_digest": "e" * 64},
            idempotency_key=update_a_key,
            principal=principal,
        )

        assert updated_a.id != created.id
        assert updated_a.previous_version_id == created.id
        assert repository.get_version(created.id, principal).digest == created.digest

        update_b_key = f"append-update-b-{suffix}"
        updated_b = repository.update_version(
            version_id=updated_a.id,
            expected_state_version=0,
            changes={"knowledge_policy_digest": "f" * 64},
            idempotency_key=update_b_key,
            principal=principal,
        )
        replayed_create = repository.create_version(
            definition_id=definition.id,
            version_number=version_number,
            capabilities=frozenset({"orders.read"}),
            package_digest=package.digest,
            model_policy_digest="a" * 64,
            knowledge_policy_digest="b" * 64,
            memory_policy_digest="c" * 64,
            capability_catalog_digest="d" * 64,
            idempotency_key=f"append-create-{suffix}",
            principal=principal,
        )
        replayed_a = repository.update_version(
            version_id=created.id,
            expected_state_version=0,
            changes={"model_policy_digest": "e" * 64},
            idempotency_key=update_a_key,
            principal=principal,
        )

    assert updated_b.previous_version_id == updated_a.id
    assert replayed_create.id == created.id
    assert replayed_create.digest == created.digest
    assert replayed_a.id == updated_a.id
    assert replayed_a.digest == updated_a.digest


def test_assignment_and_policy_binding_do_not_accept_caller_authored_authority(
    live_engine: Engine, seeded_authority: dict[str, object]
) -> None:
    from mate_platform.employee_control.repository import EmployeeControlRepository

    instance = seeded_authority["instance"]
    with live_engine.begin() as connection:
        principal = verified_principal(connection)
        repository = EmployeeControlRepository(connection)
        with pytest.raises(TypeError):
            repository.assign(
                assignment_key=f"forged-assignment-{uuid4().hex}",
                employee_instance_id=instance.id,
                human_subject_id=HUMAN_A,
                authorization_digest=principal.authorization_digest,
                policy_watermark=principal.policy_watermark,
                relationship_watermark=principal.relationship_watermark,
                revocation_watermark=principal.revocation_watermark,
                granted_scopes=frozenset({"admin.everything"}),
                idempotency_key=f"forged-assignment-key-{uuid4().hex}",
                principal=principal,
            )
        with pytest.raises(TypeError):
            repository.bind_policy(
                binding_key=f"forged-policy-{uuid4().hex}",
                employee_instance_id=instance.id,
                policy_version_digest="f" * 64,
                allowed_scopes=frozenset({"admin.everything"}),
                idempotency_key=f"forged-policy-key-{uuid4().hex}",
                principal=principal,
            )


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
    assert successor.version_number > original.version_number
    assert successor.previous_version_id == original.id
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


def test_employee_instance_and_assignment_same_key_replay_original_fact(
    live_engine: Engine, seeded_authority: dict[str, object]
) -> None:
    from mate_platform.employee_control.repository import EmployeeControlRepository

    version = seeded_authority["version"]
    existing_instance = seeded_authority["instance"]
    existing_assignment = seeded_authority["assignment"]
    control_plane = seeded_authority["control_plane"]
    employee_suffix = seeded_authority["employee_suffix"]
    with live_engine.begin() as connection:
        principal = verified_principal(connection)
        repository = EmployeeControlRepository(connection)
        instance_key = f"instance-{employee_suffix}"
        instance_a = repository.create_instance(
            employee_id=existing_instance.employee_id,
            employee_subject_id=EMPLOYEE_A,
            employee_version_id=version.id,
            employee_version_digest=version.digest,
            idempotency_key=instance_key,
            principal=principal,
        )
        instance_b = repository.create_instance(
            employee_id=instance_a.employee_id,
            employee_subject_id=EMPLOYEE_A,
            employee_version_id=version.id,
            employee_version_digest=version.digest,
            idempotency_key=instance_key,
            principal=principal,
        )
        assignment_key = f"assignment-{employee_suffix}"
        assignment_a = repository.assign(
            assignment_key=assignment_key,
            employee_instance_id=existing_assignment.employee_instance_id,
            user_context_projection=control_plane["projection"],
            delegation_grant_id=control_plane["delegation_grant_id"],
            delegation_grant_digest=control_plane["delegation_grant_digest"],
            relationship_fact_id=control_plane["relationship_fact_id"],
            relationship_fact_digest=control_plane["relationship_fact_digest"],
            idempotency_key=assignment_key,
            principal=principal,
        )
        assignment_b = repository.assign(
            assignment_key=assignment_key,
            employee_instance_id=existing_assignment.employee_instance_id,
            user_context_projection=control_plane["projection"],
            delegation_grant_id=control_plane["delegation_grant_id"],
            delegation_grant_digest=control_plane["delegation_grant_digest"],
            relationship_fact_id=control_plane["relationship_fact_id"],
            relationship_fact_digest=control_plane["relationship_fact_digest"],
            idempotency_key=assignment_key,
            principal=principal,
        )

    assert instance_b.id == instance_a.id
    assert assignment_b.id == assignment_a.id


def test_publish_replays_only_the_original_publish_key(
    live_engine: Engine, seeded_authority: dict[str, object]
) -> None:
    from mate_platform.employee_control.repository import (
        EmployeeControlRepository,
        PublishedVersionImmutable,
    )

    original = seeded_authority["version"]
    with live_engine.begin() as connection:
        principal = verified_principal(connection)
        repository = EmployeeControlRepository(connection)
        draft = repository.revise_policy(
            published_version_id=original.id,
            model_policy_digest="c" * 64,
            idempotency_key=f"publish-replay-draft-{uuid4().hex}",
            principal=principal,
        )
        publish_key = f"publish-replay-{uuid4().hex}"
        published = repository.publish(
            version_id=draft.id,
            expected_state_version=0,
            idempotency_key=publish_key,
            principal=principal,
        )
        replay = repository.publish(
            version_id=draft.id,
            expected_state_version=0,
            idempotency_key=publish_key,
            principal=principal,
        )
        assert replay.digest == published.digest
        with pytest.raises(PublishedVersionImmutable):
            repository.publish(
                version_id=draft.id,
                expected_state_version=0,
                idempotency_key=f"different-publish-{uuid4().hex}",
                principal=principal,
            )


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


def test_database_trigger_requires_draft_version_changes_to_be_append_only(
    live_engine: Engine, seeded_authority: dict[str, object]
) -> None:
    from mate_platform.employee_control.repository import EmployeeControlRepository

    definition = seeded_authority["definition"]
    package = seeded_authority["package"]
    with live_engine.begin() as connection:
        principal = verified_principal(connection)
        version_number = int(
            connection.scalar(
                sa.text(
                    "SELECT COALESCE(max(version_number), 0) + 1 "
                    "FROM employee_versions WHERE tenant_id = :tenant_id "
                    "AND employee_definition_id = :definition_id"
                ),
                {"tenant_id": TENANT_A, "definition_id": definition.id},
            )
        )
        draft = EmployeeControlRepository(connection).create_version(
            definition_id=definition.id,
            version_number=version_number,
            capabilities=frozenset({"orders.read"}),
            package_digest=package.digest,
            model_policy_digest="a" * 64,
            knowledge_policy_digest="b" * 64,
            memory_policy_digest="c" * 64,
            capability_catalog_digest="d" * 64,
            idempotency_key=f"draft-direct-create-{uuid4().hex}",
            principal=principal,
        )

    with (
        pytest.raises(sa.exc.DBAPIError, match="append-only"),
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
            {"digest": "f" * 64, "actor": HUMAN_A, "id": draft.id},
        )

    with (
        pytest.raises(sa.exc.DBAPIError, match="permission denied"),
        live_engine.begin() as connection,
    ):
        connection.exec_driver_sql(f"SET LOCAL app.tenant_id = '{TENANT_A}'")
        connection.exec_driver_sql(f"SET LOCAL app.principal_id = '{HUMAN_A}'")
        connection.exec_driver_sql(f"SET LOCAL app.correlation_id = '{uuid4()}'")
        connection.exec_driver_sql("SET LOCAL ROLE metaplatform_runtime_app")
        connection.execute(
            sa.text("DELETE FROM employee_versions WHERE id = :id"), {"id": draft.id}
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
