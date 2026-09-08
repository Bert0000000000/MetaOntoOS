from __future__ import annotations

import importlib.util
import json
from concurrent.futures import ThreadPoolExecutor
from dataclasses import replace
from datetime import UTC, datetime, timedelta
from typing import Any
from uuid import uuid4

import pytest
import sqlalchemy as sa
from conftest import (
    AUTH_AUDIENCE,
    AUTH_ISSUER,
    AUTH_KEY,
    BACKEND_ROOT,
    EMPLOYEE_A_ALT,
    EMPLOYEE_A_ALT_2,
    EMPLOYEE_B,
    HUMAN_A,
    HUMAN_A_ALT,
    HUMAN_A_ALT_2,
    HUMAN_B,
    TENANT_A,
    TENANT_B,
    authority_login_connection,
    seed_control_plane_authority,
    set_runtime_context,
    verified_principal,
)
from sqlalchemy import Engine

REVISION_PATH = (
    BACKEND_ROOT / "alembic" / "versions" / "0003_runtime_employee_artifact_core_v1.py"
)
EXPECTED_TABLES = {
    "employee_definitions",
    "employee_versions",
    "employee_instances",
    "employee_assignments",
    "business_sessions",
    "work_items",
    "employee_runs",
    "host_sessions",
    "execution_leases",
    "checkpoints",
    "runtime_commands",
    "artifacts",
    "action_plans",
    "approval_records",
    "decision_records",
    "execution_receipts",
    "side_effect_ledger",
    "employee_packages",
    "employee_teams",
    "employee_policy_bindings",
    "employee_assembly_plans",
    "ephemeral_employee_instances",
    "assembly_receipts",
    "sub_runs",
    "host_capability_contracts",
    "runtime_outbox",
}


class Recorder:
    def __init__(self) -> None:
        self.created: list[str] = []
        self.dropped: list[str] = []
        self.sql: list[str] = []
        self.calls: dict[str, tuple[object, ...]] = {}

    def create_table(self, name: str, *args: object, **kwargs: object) -> None:
        del kwargs
        self.created.append(name)
        self.calls[name] = args

    def drop_table(self, name: str, *args: object, **kwargs: object) -> None:
        del args, kwargs
        self.dropped.append(name)

    def execute(self, statement: object, *args: object, **kwargs: object) -> None:
        del args, kwargs
        self.sql.append(str(statement))

    def create_index(self, name: str, *args: object, **kwargs: object) -> None:
        del args, kwargs
        self.sql.append(f"CREATE INDEX {name}")

    def drop_index(self, name: str, *args: object, **kwargs: object) -> None:
        del args, kwargs
        self.sql.append(f"DROP INDEX {name}")

    def alter_column(self, table_name: str, column_name: str, **kwargs: object) -> None:
        self.sql.append(
            f"ALTER COLUMN {table_name}.{column_name} TYPE {kwargs.get('type_')}"
        )


def traced_revision(method: str) -> tuple[Any, Recorder]:
    assert REVISION_PATH.exists(), "Task 2 migration is absent"
    spec = importlib.util.spec_from_file_location(
        "runtime_task2_revision", REVISION_PATH
    )
    assert spec is not None and spec.loader is not None
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    recorder = Recorder()
    original = module.op
    try:
        module.op = recorder
        getattr(module, method)()
    finally:
        module.op = original
    return module, recorder


def test_revision_owns_exact_runtime_employee_artifact_tables_and_chain_link() -> None:
    module, trace = traced_revision("upgrade")

    assert module.revision == "0003_runtime_employee_artifact_core_v1"
    assert module.down_revision == "0002_control_plane_v1"
    assert set(trace.created) == EXPECTED_TABLES
    assert "ALTER COLUMN alembic_version.version_num TYPE VARCHAR(64)" in trace.sql


def test_every_authority_table_has_tenant_natural_idempotency_and_dependency_guards() -> (
    None
):
    _, trace = traced_revision("upgrade")

    for table_name in EXPECTED_TABLES - {"runtime_outbox"}:
        arguments = trace.calls[table_name]
        columns = {item.name for item in arguments if isinstance(item, sa.Column)}
        uniques = {
            item.name: tuple(item._pending_colargs)
            for item in arguments
            if isinstance(item, sa.UniqueConstraint)
        }
        foreign_targets = {
            element.target_fullname
            for item in arguments
            if isinstance(item, sa.ForeignKeyConstraint)
            for element in item.elements
        }
        assert {
            "id",
            "tenant_id",
            "natural_key",
            "idempotency_key",
            "fact_digest",
        } <= columns
        assert f"{table_name}_tenant_natural_uq" in uniques
        assert f"{table_name}_tenant_idempotency_uq" in uniques
        assert "platform_tenants.tenant_id" in foreign_targets
        assert "audit_events.audit_event_id" in foreign_targets
        assert "outbox_events.outbox_event_id" in foreign_targets

    run_targets = {
        element.target_fullname
        for item in trace.calls["employee_runs"]
        if isinstance(item, sa.ForeignKeyConstraint)
        for element in item.elements
    }
    assert {
        "business_sessions.id",
        "work_items.id",
        "work_items.business_session_id",
        "employee_versions.id",
        "employee_versions.digest",
        "employee_assignments.id",
        "employee_assignments.digest",
    } <= run_targets

    for table_name in ("employee_assembly_plans", "assembly_receipts"):
        targets = {
            element.target_fullname
            for item in trace.calls[table_name]
            if isinstance(item, sa.ForeignKeyConstraint)
            for element in item.elements
        }
        assert "approval_records.digest" in targets


def test_revision_forces_rls_under_non_bypass_role_and_uses_only_canonical_gucs() -> (
    None
):
    _, trace = traced_revision("upgrade")
    sql = "\n".join(trace.sql).lower()

    for table_name in EXPECTED_TABLES:
        assert f"alter table {table_name} enable row level security" in sql
        assert f"alter table {table_name} force row level security" in sql
        assert f"create policy {table_name}_tenant_isolation" in sql
    assert "metaplatform_runtime_app" in sql
    assert "rolsuper = false" in sql
    assert "rolbypassrls = false" in sql
    assert "rolinherit = false" in sql
    assert "current_setting('app.tenant_id', true)" in sql
    assert "current_setting('app.principal_id', true)" in sql
    assert "current_setting('app.correlation_id', true)" in sql
    assert "app.current_tenant_id" not in sql
    assert "app.employee_id" not in sql
    assert "app.human_id" not in sql
    assert "create trigger ac_employee_runs_dependencies" in sql
    assert "create trigger ac_employee_assembly_plans_dependencies" in sql


def test_revision_persists_authoritative_assembly_host_and_effect_bindings() -> None:
    _, trace = traced_revision("upgrade")

    def columns(table_name: str) -> set[str]:
        return {
            item.name for item in trace.calls[table_name] if isinstance(item, sa.Column)
        }

    assert {"granted_scopes"} <= columns("employee_assignments")
    assert {"allowed_scopes", "binding_digest"} <= columns("employee_policy_bindings")
    assert {
        "human_subject_id",
        "employee_subject_id",
        "authorization_digest",
        "policy_watermark",
        "relationship_watermark",
        "revocation_watermark",
    } <= columns("host_sessions")
    assert {
        "run_id",
        "action_plan_digest",
        "assignment_digest",
        "resource_policy_digest",
    } <= columns("employee_assembly_plans")
    assert {"executor_outcome_digest"} <= columns("side_effect_ledger")
    assert {"publish_idempotency_key"} <= columns("employee_versions")

    sql = "\n".join(trace.sql).lower()
    assert "employee_assembly_plans" in sql
    assert "zz_employee_assembly_plans_immutable" in sql


def test_downgrade_is_bounded_to_revision_owned_tables() -> None:
    _, trace = traced_revision("downgrade")

    assert set(trace.dropped) == EXPECTED_TABLES
    assert {
        "platform_tenants",
        "platform_subjects",
        "audit_events",
        "outbox_events",
    }.isdisjoint(trace.dropped)


def test_authentication_proof_cannot_be_mutated_or_replaced_by_raw_identity() -> None:
    from conftest import runtime_assertion
    from mate_tech_orchestrator.repositories.sql_store import (
        RuntimeAuthenticationAssertion,
        RuntimeAuthenticationAssertionError,
        RuntimeAuthenticationAssertionValidator,
        RuntimeRepositoryAuthorityError,
        require_verified_principal,
    )

    validator = RuntimeAuthenticationAssertionValidator(
        trusted_issuer=AUTH_ISSUER,
        trusted_audience=AUTH_AUDIENCE,
        verification_key=AUTH_KEY,
    )
    assertion = runtime_assertion()
    validated = validator.validate(assertion)
    assert validated.tenant_id == TENANT_A

    forged = replace(assertion, tenant_id=TENANT_B)
    with pytest.raises(RuntimeAuthenticationAssertionError):
        validator.validate(forged)
    with pytest.raises(RuntimeRepositoryAuthorityError):
        require_verified_principal(validated)
    with pytest.raises(RuntimeRepositoryAuthorityError):
        require_verified_principal(
            RuntimeAuthenticationAssertion(
                **{**assertion.__dict__, "signature": assertion.signature}
            )
        )


def test_database_error_is_not_masked_by_transaction_context_cleanup(
    live_engine: Engine,
) -> None:
    from mate_tech_orchestrator.repositories.sql_store import PostgreSQLAuthorityStore

    with (
        pytest.raises(sa.exc.DBAPIError, match="division by zero"),
        live_engine.begin() as connection,
    ):
        principal = verified_principal(connection)
        transaction = PostgreSQLAuthorityStore(connection).transaction(principal)
        with transaction:
            connection.exec_driver_sql("SELECT 1 / 0")


def test_concurrent_confirmed_command_creates_one_runtime_command(
    live_engine: Engine, seeded_authority: dict[str, object]
) -> None:
    from mate_kernel.runtime.contracts import RuntimeCommand
    from mate_tech_orchestrator.runtime.repository import RuntimeRepository

    seeded_run = seeded_authority["run"]
    lease = seeded_authority["lease"]

    def transition() -> object:
        with live_engine.begin() as connection:
            principal = verified_principal(connection)
            return RuntimeRepository(connection).transition_run(
                run_id=seeded_run.id,
                expected_state_version=0,
                command=RuntimeCommand(
                    kind="cancel",
                    idempotency_key="same-key-" + str(seeded_run.id),
                    lease_epoch=lease.epoch,
                ),
                principal=principal,
            )

    with ThreadPoolExecutor(max_workers=2) as executor:
        results = list(executor.map(lambda _: transition(), range(2)))

    assert {item.state_version for item in results} == {1}
    with live_engine.begin() as connection:
        connection.exec_driver_sql("SET LOCAL ROLE metaplatform_runtime_app")
        principal = verified_principal(connection)
        with RuntimeRepository(connection).transaction(principal):
            count = connection.execute(
                sa.text(
                    "SELECT count(*) FROM runtime_commands "
                    "WHERE tenant_id = :tenant_id AND run_id = :run_id "
                    "AND idempotency_key = :idempotency_key"
                ),
                {
                    "tenant_id": principal.tenant_id,
                    "run_id": seeded_run.id,
                    "idempotency_key": "same-key-" + str(seeded_run.id),
                },
            ).scalar_one()
        evidence_count = connection.execute(
            sa.text(
                "SELECT count(*) FROM runtime_commands command "
                "JOIN runtime_outbox runtime_event "
                "ON runtime_event.tenant_id = command.tenant_id "
                "AND runtime_event.resource_table = 'runtime_commands' "
                "AND runtime_event.resource_id = command.id "
                "AND runtime_event.audit_event_id = command.audit_event_id "
                "AND runtime_event.outbox_event_id = command.outbox_event_id "
                "JOIN audit_events audit ON audit.audit_event_id = command.audit_event_id "
                "JOIN outbox_events outbox ON outbox.outbox_event_id = command.outbox_event_id "
                "WHERE command.tenant_id = :tenant_id AND command.run_id = :run_id "
                "AND command.idempotency_key = :idempotency_key"
            ),
            {
                "tenant_id": principal.tenant_id,
                "run_id": seeded_run.id,
                "idempotency_key": "same-key-" + str(seeded_run.id),
            },
        ).scalar_one()
    assert count == 1
    assert evidence_count == 1


def test_work_item_and_host_open_same_key_replay_original_fact(
    live_engine: Engine, seeded_authority: dict[str, object]
) -> None:
    from mate_tech_orchestrator.runtime.repository import RuntimeRepository

    session = seeded_authority["session"]
    now = seeded_authority["now"]
    connector_id = uuid4()
    with live_engine.begin() as connection:
        principal = verified_principal(connection)
        repository = RuntimeRepository(connection)
        work_key = f"replay-work-{uuid4().hex}"
        work_a = repository.create_work_item(
            business_session_id=session.id,
            work_item_key=work_key,
            scopes=frozenset({"orders.read"}),
            budget=5,
            deadline=now + timedelta(minutes=10),
            idempotency_key=work_key,
            principal=principal,
        )
        work_b = repository.create_work_item(
            business_session_id=session.id,
            work_item_key=work_key,
            scopes=frozenset({"orders.read"}),
            budget=5,
            deadline=now + timedelta(minutes=10),
            idempotency_key=work_key,
            principal=principal,
        )
        host_key = f"replay-host-{uuid4().hex}"
        host_a = repository.open_host_session(
            business_session_id=session.id,
            host="codex",
            host_version="2026.09",
            connector_instance_id=connector_id,
            ttl=timedelta(minutes=10),
            idempotency_key=host_key,
            principal=principal,
        )
        host_b = repository.open_host_session(
            business_session_id=session.id,
            host="codex",
            host_version="2026.09",
            connector_instance_id=connector_id,
            ttl=timedelta(minutes=10),
            idempotency_key=host_key,
            principal=principal,
        )

    assert work_a.id == work_b.id
    assert host_a.id == host_b.id


def test_work_item_create_replay_reads_the_existing_work_item_fact(
    live_engine: Engine, seeded_authority: dict[str, object]
) -> None:
    """The create idempotency lookup must query the work_items relation."""

    from mate_tech_orchestrator.runtime.repository import RuntimeRepository

    session = seeded_authority["session"]
    now = seeded_authority["now"]
    with live_engine.begin() as connection:
        principal = verified_principal(connection)
        repository = RuntimeRepository(connection)
        work_key = f"replay-existing-{uuid4().hex}"
        first = repository.create_work_item(
            business_session_id=session.id,
            work_item_key=work_key,
            scopes=frozenset({"orders.read"}),
            budget=5,
            deadline=now + timedelta(minutes=10),
            idempotency_key=work_key,
            principal=principal,
        )
        replay = repository.create_work_item(
            business_session_id=session.id,
            work_item_key=work_key,
            scopes=frozenset({"orders.read"}),
            budget=5,
            deadline=now + timedelta(minutes=10),
            idempotency_key=work_key,
            principal=principal,
        )

    assert replay.id == first.id


def test_work_item_create_replay_canonicalizes_dependency_order(
    live_engine: Engine, seeded_authority: dict[str, object]
) -> None:
    """Equivalent dependency sets replay the same immutable create fact."""

    from mate_tech_orchestrator.runtime.repository import RuntimeRepository

    session = seeded_authority["session"]
    now = seeded_authority["now"]
    with live_engine.begin() as connection:
        principal = verified_principal(connection)
        repository = RuntimeRepository(connection)
        prerequisite_a = repository.create_work_item(
            business_session_id=session.id,
            work_item_key=f"dependency-a-{uuid4().hex}",
            scopes=frozenset({"orders.read"}),
            budget=5,
            deadline=now + timedelta(minutes=10),
            idempotency_key=f"dependency-a-{uuid4().hex}",
            principal=principal,
        )
        prerequisite_b = repository.create_work_item(
            business_session_id=session.id,
            work_item_key=f"dependency-b-{uuid4().hex}",
            scopes=frozenset({"orders.read"}),
            budget=5,
            deadline=now + timedelta(minutes=10),
            idempotency_key=f"dependency-b-{uuid4().hex}",
            principal=principal,
        )
        dependency_ids = tuple(
            sorted((prerequisite_a.id, prerequisite_b.id), key=str)
        )
        work_key = f"replay-dependency-order-{uuid4().hex}"
        first = repository.create_work_item(
            business_session_id=session.id,
            work_item_key=work_key,
            scopes=frozenset({"orders.read"}),
            budget=5,
            deadline=now + timedelta(minutes=10),
            idempotency_key=work_key,
            principal=principal,
            dependency_ids=tuple(reversed(dependency_ids)),
        )
        replay = repository.create_work_item(
            business_session_id=session.id,
            work_item_key=work_key,
            scopes=frozenset({"orders.read"}),
            budget=5,
            deadline=now + timedelta(minutes=10),
            idempotency_key=work_key,
            principal=principal,
            dependency_ids=dependency_ids,
        )

    assert replay.id == first.id
    assert tuple(dep.depends_on_work_item_id for dep in replay.dependencies) == dependency_ids


def test_same_tenant_other_subject_cannot_open_acquire_assert_or_revoke_host(
    live_engine: Engine, seeded_authority: dict[str, object]
) -> None:
    from mate_platform.employee_control.repository import EmployeeControlRepository
    from mate_tech_orchestrator.repositories.sql_store import (
        RuntimeRepositoryAuthorityError,
    )
    from mate_tech_orchestrator.runtime.repository import RuntimeRepository

    session = seeded_authority["session"]
    host = seeded_authority["host"]
    run = seeded_authority["run"]
    lease = seeded_authority["lease"]
    version = seeded_authority["version"]
    with live_engine.begin() as connection:
        other = verified_principal(
            connection, human_id=HUMAN_A_ALT, employee_id=EMPLOYEE_A_ALT
        )
        suffix = uuid4().hex
        employees = EmployeeControlRepository(connection)
        alternate_instance = employees.create_instance(
            employee_id=str(EMPLOYEE_A_ALT),
            employee_subject_id=EMPLOYEE_A_ALT,
            employee_version_id=version.id,
            employee_version_digest=version.digest,
            idempotency_key=f"foreign-instance-{suffix}",
            principal=other,
        )
        alternate_control = seed_control_plane_authority(
            connection,
            principal=other,
            employee_instance_id=alternate_instance.id,
        )
        employees.assign(
            assignment_key=f"foreign-assignment-{suffix}",
            employee_instance_id=alternate_instance.id,
            user_context_projection=alternate_control["projection"],
            delegation_grant_id=alternate_control["delegation_grant_id"],
            delegation_grant_digest=alternate_control["delegation_grant_digest"],
            relationship_fact_id=alternate_control["relationship_fact_id"],
            relationship_fact_digest=alternate_control["relationship_fact_digest"],
            idempotency_key=f"foreign-assignment-{suffix}",
            principal=other,
        )
        repository = RuntimeRepository(connection)
        with pytest.raises(RuntimeRepositoryAuthorityError):
            repository.open_host_session(
                business_session_id=session.id,
                host="codex",
                host_version="2026.09",
                connector_instance_id=uuid4(),
                ttl=timedelta(minutes=5),
                idempotency_key=f"foreign-open-{uuid4().hex}",
                principal=other,
            )
        with pytest.raises(RuntimeRepositoryAuthorityError):
            repository.acquire_lease(
                run_id=run.id,
                host_session_id=host.id,
                expected_epoch=lease.epoch,
                ttl=timedelta(minutes=5),
                principal=other,
            )
        with pytest.raises(RuntimeRepositoryAuthorityError):
            repository.assert_current_lease(lease, other)
        with pytest.raises(RuntimeRepositoryAuthorityError):
            repository.revoke_host_session(
                host_session_id=host.id,
                idempotency_key=f"foreign-revoke-{uuid4().hex}",
                principal=other,
            )


def test_execution_lease_read_returns_current_and_history_with_dual_subject_fencing(
    live_engine: Engine, seeded_authority: dict[str, object]
) -> None:
    from mate_tech_orchestrator.runtime.repository import (
        RuntimeRepository,
        RuntimeResourceNotFound,
    )

    run = seeded_authority["run"]
    lease = seeded_authority["lease"]
    with live_engine.begin() as connection:
        principal = verified_principal(connection)
        repository = RuntimeRepository(connection)

        current = repository.get_lease(run.id, principal)
        history = repository.list_leases(run.id, principal)

        assert current == lease
        assert history == (lease,)

        other = verified_principal(
            connection, human_id=HUMAN_A_ALT, employee_id=EMPLOYEE_A_ALT
        )
        with pytest.raises(RuntimeResourceNotFound):
            repository.get_lease(run.id, other)


@pytest.mark.parametrize(
    ("mismatch", "overrides", "watermark_key"),
    [
        ("tenant", {"tenant_id": TENANT_B, "human_id": HUMAN_B, "employee_id": EMPLOYEE_B}, None),
        ("human subject", {"human_id": HUMAN_A_ALT}, None),
        ("employee subject", {"employee_id": EMPLOYEE_A_ALT}, None),
        ("authorization digest", {"authorization_digest": "f" * 64}, None),
        ("policy watermark", {"policy_watermark": "14"}, "runtime.authorization"),
        (
            "relationship watermark",
            {"relationship_watermark": "14"},
            "runtime.relationship",
        ),
        (
            "revocation watermark",
            {"revocation_watermark": "14"},
            "runtime.revocation",
        ),
    ],
)
def test_checkpoint_reads_fail_closed_for_each_run_authority_mismatch(
    live_engine: Engine,
    seeded_authority: dict[str, object],
    mismatch: str,
    overrides: dict[str, object],
    watermark_key: str | None,
) -> None:
    """Both checkpoint readers must hide facts when any Run authority pin differs."""

    from mate_kernel.runtime.contracts import RunCheckpoint
    from mate_tech_orchestrator.runtime.repository import (
        RuntimeRepository,
        RuntimeResourceNotFound,
    )

    run = seeded_authority["run"]
    lease = seeded_authority["lease"]
    with live_engine.connect() as connection:
        transaction = connection.begin()
        try:
            principal = verified_principal(connection)
            repository = RuntimeRepository(connection)

            assert repository.list_checkpoints(run.id, principal) == ()
            checkpoint = RunCheckpoint(
                id=uuid4(),
                tenant_id=run.tenant_id,
                run_id=run.id,
                sequence=1,
                state_ref=f"s3://runtime/checkpoint/read-{uuid4().hex}",
                state_digest="a" * 64,
                employee_version_digest=run.employee_version_digest,
                authorization_digest=run.authorization_digest,
                created_at=seeded_authority["now"],
            )
            repository.put_checkpoint(
                checkpoint,
                lease=lease,
                idempotency_key=f"checkpoint-read-{uuid4().hex}",
                principal=principal,
            )
            assert repository.get_checkpoint(run.id, checkpoint.sequence, principal) == checkpoint
            assert repository.list_checkpoints(run.id, principal) == (checkpoint,)
            if watermark_key is not None:
                connection.execute(
                    sa.text(
                        "UPDATE policy_watermarks SET watermark_value = 14 "
                        "WHERE tenant_id = :tenant_id AND policy_key = :policy_key"
                    ),
                    {"tenant_id": TENANT_A, "policy_key": watermark_key},
                )
            mismatched_principal = verified_principal(connection, **overrides)

            with pytest.raises(RuntimeResourceNotFound, match="not visible"):
                repository.get_checkpoint(run.id, checkpoint.sequence, mismatched_principal)
            with pytest.raises(RuntimeResourceNotFound, match="not visible"):
                repository.list_checkpoints(run.id, mismatched_principal)
        finally:
            transaction.rollback()


def test_runtime_command_read_returns_immutable_fact_with_dual_subject_fencing(
    live_engine: Engine, seeded_authority: dict[str, object]
) -> None:
    from mate_kernel.runtime.contracts import RuntimeCommand
    from mate_tech_orchestrator.runtime.repository import (
        RuntimeRepository,
        RuntimeResourceNotFound,
    )

    run = seeded_authority["run"]
    lease = seeded_authority["lease"]
    key = f"read-command-{uuid4().hex}"
    with live_engine.begin() as connection:
        principal = verified_principal(connection)
        repository = RuntimeRepository(connection)
        repository.transition_run(
            run_id=run.id,
            expected_state_version=0,
            command=RuntimeCommand(
                kind="cancel", idempotency_key=key, lease_epoch=lease.epoch
            ),
            principal=principal,
        )

        command = repository.get_runtime_command(run.id, key, principal)
        assert command.run_id == run.id
        assert command.idempotency_key == key
        assert command.result_state == "CANCELLED"
        assert command.executor_human_id == principal.human_id
        assert command.executor_employee_id == principal.employee_id

        other = verified_principal(
            connection, human_id=HUMAN_A_ALT, employee_id=EMPLOYEE_A_ALT
        )
        with pytest.raises(RuntimeResourceNotFound):
            repository.get_runtime_command(run.id, key, other)


def test_direct_application_role_cannot_mutate_another_subject_host_session(
    live_engine: Engine, seeded_authority: dict[str, object]
) -> None:
    host = seeded_authority["host"]
    with (
        pytest.raises(sa.exc.DBAPIError, match="permission denied"),
        live_engine.begin() as connection,
    ):
        other = verified_principal(
            connection, human_id=HUMAN_A_ALT, employee_id=EMPLOYEE_A_ALT
        )
        connection.execute(
            sa.text("SELECT set_config('app.tenant_id', :value, true)"),
            {"value": str(other.tenant_id)},
        )
        connection.execute(
            sa.text("SELECT set_config('app.principal_id', :value, true)"),
            {"value": str(other.human_id)},
        )
        connection.execute(
            sa.text("SELECT set_config('app.correlation_id', :value, true)"),
            {"value": str(other.correlation_id)},
        )
        connection.exec_driver_sql("SET LOCAL ROLE metaplatform_runtime_app")
        connection.execute(
            sa.text(
                "UPDATE host_sessions SET state = 'REVOKED', "
                "state_version = state_version + 1, revoked_at = CURRENT_TIMESTAMP, "
                "expires_at = CURRENT_TIMESTAMP, created_by = :actor, updated_by = :actor "
                "WHERE tenant_id = :tenant_id AND id = :id"
            ),
            {"actor": other.human_id, "tenant_id": other.tenant_id, "id": host.id},
        )


def test_runtime_application_role_cannot_write_control_plane_authority(
    live_engine: Engine, seeded_authority: dict[str, object]
) -> None:
    policy = seeded_authority["control_plane"]["policy_fact_id"]
    with (
        pytest.raises(sa.exc.DBAPIError, match="permission denied"),
        live_engine.begin() as connection,
    ):
        principal = verified_principal(connection)
        connection.exec_driver_sql("SET LOCAL ROLE metaplatform_runtime_app")
        connection.execute(
            sa.text(
                "UPDATE policy_versions SET payload = payload "
                "WHERE tenant_id = :tenant_id AND id = :id AND status = 'PUBLISHED'"
            ),
            {"tenant_id": principal.tenant_id, "id": policy},
        )


def test_runtime_control_plane_resolvers_reject_foreign_tenant_arguments(
    live_engine: Engine,
) -> None:
    with live_engine.connect() as connection:
        transaction = connection.begin()
        try:
            current = verified_principal(connection)
            current_authority = seed_control_plane_authority(
                connection,
                principal=current,
                employee_instance_id=uuid4(),
                policy_digest="a" * 64,
            )
            foreign = verified_principal(
                connection,
                tenant_id=TENANT_B,
                human_id=HUMAN_B,
                employee_id=EMPLOYEE_B,
            )
            foreign_authority = seed_control_plane_authority(
                connection,
                principal=foreign,
                employee_instance_id=uuid4(),
                policy_digest="b" * 64,
            )
            foreign_parameters = {
                "tenant_id": foreign.tenant_id,
                "human_id": foreign.human_id,
                "employee_id": foreign.employee_id,
                "authorization": foreign.authorization_digest,
                "policy": foreign.policy_watermark,
                "relationship": foreign.relationship_watermark,
                "revocation": foreign.revocation_watermark,
                "projection": foreign_authority["projection"].digest,
                "projection_expires_at": foreign_authority["projection"].expires_at,
                "grant_id": foreign_authority["delegation_grant_id"],
                "grant_digest": foreign_authority["delegation_grant_digest"],
                "relationship_id": foreign_authority["relationship_fact_id"],
                "relationship_digest": foreign_authority["relationship_fact_digest"],
            }
            dual_subject_sql = sa.text(
                "SELECT count(*) FROM public.verify_runtime_dual_subject("
                ":tenant_id, :human_id, :employee_id, :policy, :relationship, :revocation)"
            )
            scope_sql = sa.text(
                "SELECT count(*) FROM public.runtime_resolve_assignment_scopes("
                ":tenant_id, :human_id, :employee_id, :authorization, :policy, "
                ":relationship, :revocation, :projection, :projection_expires_at, "
                ":grant_id, :grant_digest, :relationship_id, :relationship_digest)"
            )

            set_runtime_context(connection, foreign)
            connection.exec_driver_sql("SET LOCAL ROLE metaplatform_runtime_app")
            assert (
                connection.execute(dual_subject_sql, foreign_parameters).scalar_one()
                == 1
            )
            assert connection.execute(scope_sql, foreign_parameters).scalar_one() == 1

            connection.exec_driver_sql("RESET ROLE")
            set_runtime_context(connection, current)
            connection.exec_driver_sql("SET LOCAL ROLE metaplatform_runtime_app")
            assert (
                connection.execute(dual_subject_sql, foreign_parameters).scalar_one()
                == 0
            )
            assert connection.execute(scope_sql, foreign_parameters).scalar_one() == 0

            current_parameters = {
                **foreign_parameters,
                "tenant_id": current.tenant_id,
                "human_id": current.human_id,
                "employee_id": current.employee_id,
                "authorization": current.authorization_digest,
                "policy": current.policy_watermark,
                "relationship": current.relationship_watermark,
                "revocation": current.revocation_watermark,
                "projection": current_authority["projection"].digest,
                "projection_expires_at": current_authority["projection"].expires_at,
                "grant_id": current_authority["delegation_grant_id"],
                "grant_digest": current_authority["delegation_grant_digest"],
                "relationship_id": current_authority["relationship_fact_id"],
                "relationship_digest": current_authority["relationship_fact_digest"],
            }
            assert connection.execute(scope_sql, current_parameters).scalar_one() == 1
        finally:
            transaction.rollback()


def test_executor_and_maintenance_functions_have_disjoint_database_roles(
    live_engine: Engine,
) -> None:
    with live_engine.begin() as connection:
        privileges = connection.execute(
            sa.text(
                "SELECT "
                "to_regprocedure('public.runtime_record_executor_outcome(uuid,text,uuid,uuid,uuid,uuid,bigint,uuid,text,text,timestamptz,text,text,text)') IS NULL, "
                "to_regprocedure('public.runtime_record_executor_outcome(uuid,text,uuid,uuid,uuid,uuid,bigint,text,text,timestamptz,text)') IS NOT NULL, "
                "to_regprocedure('public.runtime_complete_execution(uuid,uuid,text)') IS NULL, "
                "to_regprocedure('public.runtime_complete_execution(uuid)') IS NOT NULL, "
                "has_function_privilege('metaplatform_runtime_app', "
                "to_regprocedure('public.runtime_record_executor_outcome(uuid,text,uuid,uuid,uuid,uuid,bigint,text,text,timestamptz,text)'), "
                "'EXECUTE'), "
                "has_function_privilege('metaplatform_runtime_executor', "
                "to_regprocedure('public.runtime_record_executor_outcome(uuid,text,uuid,uuid,uuid,uuid,bigint,text,text,timestamptz,text)'), "
                "'EXECUTE'), "
                "has_function_privilege('metaplatform_runtime_app', "
                "to_regprocedure('public.runtime_complete_execution(uuid)'), 'EXECUTE'), "
                "has_function_privilege('metaplatform_runtime_executor', "
                "to_regprocedure('public.runtime_complete_execution(uuid)'), 'EXECUTE'), "
                "has_function_privilege('metaplatform_runtime_app', "
                "'public.runtime_maintenance_fence_host_session(uuid)', 'EXECUTE'), "
                "has_function_privilege('metaplatform_runtime_maintenance', "
                "'public.runtime_maintenance_fence_host_session(uuid)', 'EXECUTE'), "
                "has_function_privilege('metaplatform_runtime_app', "
                "'public.runtime_maintenance_cleanup_run(uuid)', 'EXECUTE'), "
                "has_function_privilege('metaplatform_runtime_maintenance', "
                "'public.runtime_maintenance_cleanup_run(uuid)', 'EXECUTE')"
            )
        ).one()
        assert privileges == (
            True,
            True,
            True,
            True,
            False,
            True,
            True,
            False,
            False,
            True,
            False,
            True,
        )


def test_runtime_login_cannot_assume_executor_database_role(
    live_engine: Engine, database_url: str
) -> None:
    login_name = f"metaplatform_runtime_test_{uuid4().hex}"
    with (
        authority_login_connection(
            live_engine,
            database_url,
            authority_role="metaplatform_runtime_app",
            login_name=login_name,
        ) as connection,
        pytest.raises(sa.exc.DBAPIError, match="permission denied to set role"),
    ):
        connection.exec_driver_sql("SET LOCAL ROLE metaplatform_runtime_executor")


def test_runtime_service_implements_authority_port_and_owned_persistence(
    live_engine: Engine, seeded_authority: dict[str, object]
) -> None:
    from mate_kernel.artifact.contracts import canonical_content_digest
    from mate_kernel.runtime.contracts import (
        HostCapabilityContract,
        RunCheckpoint,
        RuntimeAuthority,
    )
    from mate_tech_orchestrator.employees.assembly import EmployeeAssemblyService
    from mate_tech_orchestrator.runtime.repository import RuntimeRepository
    from mate_tech_orchestrator.runtime.service import RuntimeService

    run = seeded_authority["run"]
    lease = seeded_authority["lease"]
    now = seeded_authority["now"]
    with live_engine.begin() as connection:
        principal = verified_principal(connection)
        repository = RuntimeRepository(connection)
        service = RuntimeService(
            repository,
            principal=principal,
            assembly=EmployeeAssemblyService(connection),
        )
        assert isinstance(service, RuntimeAuthority)
        checkpoint = RunCheckpoint(
            id=uuid4(),
            tenant_id=run.tenant_id,
            run_id=run.id,
            sequence=1,
            state_ref="s3://runtime/checkpoint/1",
            state_digest="a" * 64,
            employee_version_digest=run.employee_version_digest,
            authorization_digest=run.authorization_digest,
            created_at=now,
        )
        checkpoint_key = f"checkpoint-{uuid4().hex}"
        persisted_checkpoint = service.put_checkpoint(
            checkpoint, lease=lease, idempotency_key=checkpoint_key
        )
        replayed_checkpoint = service.put_checkpoint(
            checkpoint, lease=lease, idempotency_key=checkpoint_key
        )
        second_checkpoint = RunCheckpoint(
            id=uuid4(),
            tenant_id=run.tenant_id,
            run_id=run.id,
            sequence=2,
            state_ref="s3://runtime/checkpoint/2",
            state_digest="b" * 64,
            employee_version_digest=run.employee_version_digest,
            authorization_digest=run.authorization_digest,
            created_at=now,
        )
        persisted_second_checkpoint = service.put_checkpoint(
            second_checkpoint,
            lease=lease,
            idempotency_key=f"checkpoint-{uuid4().hex}",
        )
        assert service.get_checkpoint(run.id, 1, principal) == checkpoint
        assert service.get_checkpoint(run.id, 2, principal) == second_checkpoint
        assert service.list_checkpoints(run.id, principal) == (
            checkpoint,
            second_checkpoint,
        )
        contract = HostCapabilityContract(
            host="codex",
            host_version="2026.09",
            connector_version="1.0.0",
            transport="streamable-http",
            capabilities={"runtime.transition": "SUPPORTED"},
        )
        contract_digest = canonical_content_digest(
            "host-capability-contract", "1.0", contract.model_dump(mode="json")
        )
        contract_key = f"host-contract-{uuid4().hex}"
        persisted_contract = service.put_host_capability_contract(
            contract,
            host_session_id=seeded_authority["host"].id,
            contract_digest=contract_digest,
            idempotency_key=contract_key,
        )
        replayed_contract = service.put_host_capability_contract(
            contract,
            host_session_id=seeded_authority["host"].id,
            contract_digest=contract_digest,
            idempotency_key=contract_key,
        )

    assert persisted_checkpoint.id == checkpoint.id
    assert replayed_checkpoint == checkpoint
    assert persisted_second_checkpoint == second_checkpoint
    assert persisted_contract == contract_digest
    assert replayed_contract == contract_digest


def test_watermark_advance_rejects_checkpoint_and_host_capability_replay(
    live_engine: Engine, seeded_authority: dict[str, object]
) -> None:
    from mate_kernel.artifact.contracts import canonical_content_digest
    from mate_kernel.runtime.contracts import (
        HostCapabilityContract,
        RunCheckpoint,
        StaleLease,
    )
    from mate_tech_orchestrator.repositories.sql_store import (
        RuntimeRepositoryAuthorityError,
    )
    from mate_tech_orchestrator.runtime.repository import RuntimeRepository

    run = seeded_authority["run"]
    host = seeded_authority["host"]
    now = seeded_authority["now"]
    checkpoint = RunCheckpoint(
        id=uuid4(),
        tenant_id=run.tenant_id,
        run_id=run.id,
        sequence=818,
        state_ref="s3://runtime/checkpoint/stale-authority",
        state_digest="a" * 64,
        employee_version_digest=run.employee_version_digest,
        authorization_digest=run.authorization_digest,
        created_at=now,
    )
    contract = HostCapabilityContract(
        host="codex",
        host_version="2026.09",
        connector_version=f"watermark-{uuid4().hex}",
        transport="streamable-http",
        capabilities={"runtime.transition": "SUPPORTED"},
    )
    digest = canonical_content_digest(
        "host-capability-contract", "1.0", contract.model_dump(mode="json")
    )
    with live_engine.connect() as connection:
        transaction = connection.begin()
        try:
            connection.execute(
                sa.text(
                    "UPDATE policy_watermarks SET watermark_value = 14 "
                    "WHERE tenant_id = :tenant_id AND policy_key = 'runtime.authorization'"
                ),
                {"tenant_id": TENANT_A},
            )
            advanced = verified_principal(connection, policy_watermark="14")
            repository = RuntimeRepository(connection)
            with pytest.raises(StaleLease):
                repository.put_checkpoint(
                    checkpoint,
                    lease=seeded_authority["lease"],
                    idempotency_key=f"stale-checkpoint-{uuid4().hex}",
                    principal=advanced,
                )
            with pytest.raises(RuntimeRepositoryAuthorityError):
                repository.put_host_capability_contract(
                    contract,
                    host_session_id=host.id,
                    contract_digest=digest,
                    idempotency_key=f"stale-contract-{uuid4().hex}",
                    principal=advanced,
                )
        finally:
            transaction.rollback()


@pytest.mark.parametrize(
    ("session_update", "expected"),
    [
        ("state = 'CLOSED', state_version = state_version + 1", "closed"),
        ("policy_watermark = 'stale-session-watermark'", "stale"),
    ],
)
def test_business_session_authority_rejects_checkpoint_and_host_capability(
    live_engine: Engine,
    seeded_authority: dict[str, object],
    session_update: str,
    expected: str,
) -> None:
    del expected
    from mate_kernel.artifact.contracts import canonical_content_digest
    from mate_kernel.runtime.contracts import (
        HostCapabilityContract,
        RunCheckpoint,
        StaleLease,
    )
    from mate_tech_orchestrator.repositories.sql_store import (
        RuntimeRepositoryAuthorityError,
    )
    from mate_tech_orchestrator.runtime.repository import RuntimeRepository

    run = seeded_authority["run"]
    with live_engine.connect() as connection:
        transaction = connection.begin()
        try:
            principal = verified_principal(connection)
            set_runtime_context(connection, principal)
            connection.execute(
                sa.text(
                    f"UPDATE business_sessions SET {session_update}, updated_by = :actor "
                    "WHERE tenant_id = :tenant_id AND id = :id"
                ),
                {
                    "actor": principal.human_id,
                    "tenant_id": principal.tenant_id,
                    "id": seeded_authority["session"].id,
                },
            )
            repository = RuntimeRepository(connection)
            checkpoint = RunCheckpoint(
                id=uuid4(),
                tenant_id=run.tenant_id,
                run_id=run.id,
                sequence=819,
                state_ref="s3://runtime/checkpoint/session-authority",
                state_digest="a" * 64,
                employee_version_digest=run.employee_version_digest,
                authorization_digest=run.authorization_digest,
                created_at=seeded_authority["now"],
            )
            with pytest.raises(StaleLease):
                repository.put_checkpoint(
                    checkpoint,
                    lease=seeded_authority["lease"],
                    idempotency_key=f"session-checkpoint-{uuid4().hex}",
                    principal=principal,
                )
            contract = HostCapabilityContract(
                host="codex",
                host_version="2026.09",
                connector_version=f"session-{uuid4().hex}",
                transport="streamable-http",
                capabilities={"runtime.transition": "SUPPORTED"},
            )
            digest = canonical_content_digest(
                "host-capability-contract", "1.0", contract.model_dump(mode="json")
            )
            with pytest.raises(RuntimeRepositoryAuthorityError):
                repository.put_host_capability_contract(
                    contract,
                    host_session_id=seeded_authority["host"].id,
                    contract_digest=digest,
                    idempotency_key=f"session-contract-{uuid4().hex}",
                    principal=principal,
                )
        finally:
            transaction.rollback()


@pytest.mark.parametrize(
    "ended_host_authority",
    ["host_expired", "session_closed", "assignment_revoked", "disabled_human"],
)
def test_terminal_maintenance_fences_host_and_lease_after_authority_ends(
    live_engine: Engine,
    seeded_authority: dict[str, object],
    ended_host_authority: str,
) -> None:
    from mate_tech_orchestrator.runtime.repository import RuntimeMaintenanceRepository

    with live_engine.connect() as connection:
        transaction = connection.begin()
        try:
            principal = verified_principal(connection)
            set_runtime_context(connection, principal)
            if ended_host_authority == "host_expired":
                connection.execute(
                    sa.text(
                        "UPDATE host_sessions "
                        "SET expires_at = opened_at + interval '1 microsecond', "
                        "updated_by = :actor WHERE tenant_id = :tenant_id AND id = :id"
                    ),
                    {
                        "actor": principal.human_id,
                        "tenant_id": principal.tenant_id,
                        "id": seeded_authority["host"].id,
                    },
                )
            elif ended_host_authority == "session_closed":
                connection.execute(
                    sa.text(
                        "UPDATE business_sessions SET state = 'CLOSED', "
                        "state_version = state_version + 1, updated_by = :actor "
                        "WHERE tenant_id = :tenant_id AND id = :id"
                    ),
                    {
                        "actor": principal.human_id,
                        "tenant_id": principal.tenant_id,
                        "id": seeded_authority["session"].id,
                    },
                )
            elif ended_host_authority == "assignment_revoked":
                connection.execute(
                    sa.text(
                        "UPDATE employee_assignments SET state = 'REVOKED', "
                        "state_version = state_version + 1, updated_by = :actor "
                        "WHERE tenant_id = :tenant_id AND id = :id"
                    ),
                    {
                        "actor": principal.human_id,
                        "tenant_id": principal.tenant_id,
                        "id": seeded_authority["assignment"].id,
                    },
                )
            else:
                connection.execute(
                    sa.text(
                        "UPDATE platform_subjects SET is_enabled = false "
                        "WHERE tenant_id = :tenant_id AND subject_id = :human_id"
                    ),
                    {
                        "tenant_id": principal.tenant_id,
                        "human_id": principal.human_id,
                    },
                )
            with (
                pytest.raises(sa.exc.DBAPIError, match="permission denied"),
                connection.begin_nested(),
            ):
                connection.exec_driver_sql("SET LOCAL ROLE metaplatform_runtime_app")
                connection.execute(
                    sa.text(
                        "UPDATE host_sessions SET state = 'REVOKED', "
                        "state_version = state_version + 1, revoked_at = CURRENT_TIMESTAMP, "
                        "updated_by = :actor WHERE tenant_id = :tenant_id AND id = :id"
                    ),
                    {
                        "actor": principal.human_id,
                        "tenant_id": principal.tenant_id,
                        "id": seeded_authority["host"].id,
                    },
                )
            RuntimeMaintenanceRepository(connection).fence_host_session(
                host_session_id=seeded_authority["host"].id
            )
            host_state, lease_revoked_at, lease_epoch = connection.execute(
                sa.text(
                    "SELECT host.state, lease.revoked_at, run.lease_epoch "
                    "FROM host_sessions host JOIN execution_leases lease "
                    "ON lease.tenant_id = host.tenant_id AND lease.host_session_id = host.id "
                    "JOIN employee_runs run ON run.tenant_id = lease.tenant_id "
                    "AND run.id = lease.run_id WHERE host.id = :id"
                ),
                {"id": seeded_authority["host"].id},
            ).one()
            assert host_state == "REVOKED"
            assert lease_revoked_at is not None
            assert lease_epoch == seeded_authority["lease"].epoch + 1
            RuntimeMaintenanceRepository(connection).fence_host_session(
                host_session_id=seeded_authority["host"].id
            )
            assert (
                connection.execute(
                    sa.text("SELECT lease_epoch FROM employee_runs WHERE id = :id"),
                    {"id": seeded_authority["run"].id},
                ).scalar_one()
                == lease_epoch
            )
        finally:
            transaction.rollback()


def test_terminal_maintenance_rejects_a_fully_current_host_and_run(
    live_engine: Engine, seeded_authority: dict[str, object]
) -> None:
    with live_engine.connect() as connection:
        transaction = connection.begin()
        try:
            before = connection.execute(
                sa.text(
                    "SELECT host.state, host.revoked_at, lease.revoked_at, run.lease_epoch "
                    "FROM host_sessions host JOIN execution_leases lease "
                    "ON lease.tenant_id = host.tenant_id AND lease.host_session_id = host.id "
                    "JOIN employee_runs run ON run.tenant_id = lease.tenant_id "
                    "AND run.id = lease.run_id WHERE host.id = :id"
                ),
                {"id": seeded_authority["host"].id},
            ).one()
            with (
                pytest.raises(
                    sa.exc.DBAPIError, match="normal authority remains current"
                ),
                connection.begin_nested(),
            ):
                connection.exec_driver_sql(
                    "SET LOCAL ROLE metaplatform_runtime_maintenance"
                )
                connection.execute(
                    sa.text(
                        "SELECT public.runtime_maintenance_fence_host_session(:host_id)"
                    ),
                    {"host_id": seeded_authority["host"].id},
                )
            with (
                pytest.raises(
                    sa.exc.DBAPIError, match="run-scoped authority remains current"
                ),
                connection.begin_nested(),
            ):
                connection.exec_driver_sql(
                    "SET LOCAL ROLE metaplatform_runtime_maintenance"
                )
                connection.execute(
                    sa.text("SELECT public.runtime_maintenance_cleanup_run(:run_id)"),
                    {"run_id": seeded_authority["run"].id},
                )
            after = connection.execute(
                sa.text(
                    "SELECT host.state, host.revoked_at, lease.revoked_at, run.lease_epoch "
                    "FROM host_sessions host JOIN execution_leases lease "
                    "ON lease.tenant_id = host.tenant_id AND lease.host_session_id = host.id "
                    "JOIN employee_runs run ON run.tenant_id = lease.tenant_id "
                    "AND run.id = lease.run_id WHERE host.id = :id"
                ),
                {"id": seeded_authority["host"].id},
            ).one()
            assert after == before
        finally:
            transaction.rollback()


def test_maintenance_does_not_fence_a_host_serving_another_current_run(
    live_engine: Engine, seeded_authority: dict[str, object]
) -> None:
    from mate_tech_orchestrator.runtime.repository import (
        RuntimeMaintenanceRepository,
        RuntimeRepository,
    )
    from mate_tech_orchestrator.runtime.service import RuntimeService

    source_run = seeded_authority["run"]
    with live_engine.connect() as connection:
        transaction = connection.begin()
        try:
            principal = verified_principal(connection)
            runtime = RuntimeService(RuntimeRepository(connection), principal=principal)
            suffix = uuid4().hex
            work = runtime.create_work_item(
                business_session_id=seeded_authority["session"].id,
                work_item_key=f"multi-run-work-{suffix}",
                assigned_employee_instance_id=seeded_authority["instance"].id,
                scopes=source_run.scopes,
                budget=source_run.budget,
                deadline=source_run.deadline,
                idempotency_key=f"multi-run-work-{suffix}",
            )
            current_run = runtime.create_run(
                run_key=f"multi-run-{suffix}",
                business_session_id=seeded_authority["session"].id,
                work_item_id=work.id,
                employee_instance_id=seeded_authority["instance"].id,
                employee_version_id=seeded_authority["version"].id,
                employee_version_digest=source_run.employee_version_digest,
                assignment_id=seeded_authority["assignment"].id,
                assignment_digest=source_run.assignment_digest,
                ontology_digest=source_run.ontology_digest,
                model_policy_digest=source_run.model_policy_digest,
                knowledge_policy_digest=source_run.knowledge_policy_digest,
                memory_policy_digest=source_run.memory_policy_digest,
                capability_catalog_digest=source_run.capability_catalog_digest,
                configuration_digest=source_run.configuration_digest,
                scopes=source_run.scopes,
                budget=source_run.budget,
                deadline=source_run.deadline,
                idempotency_key=f"multi-run-{suffix}",
            )
            current_lease = runtime.acquire_lease(
                current_run.id,
                seeded_authority["host"].id,
                0,
                timedelta(minutes=30),
            )
            set_runtime_context(connection, principal)
            connection.execute(
                sa.text(
                    "UPDATE employee_runs SET state = 'SUCCEEDED', "
                    "state_version = state_version + 1, updated_by = :actor "
                    "WHERE tenant_id = :tenant_id AND id = :id"
                ),
                {
                    "actor": principal.human_id,
                    "tenant_id": principal.tenant_id,
                    "id": source_run.id,
                },
            )

            with (
                pytest.raises(
                    sa.exc.DBAPIError, match="normal authority remains current"
                ),
                connection.begin_nested(),
            ):
                RuntimeMaintenanceRepository(connection).fence_host_session(
                    host_session_id=seeded_authority["host"].id
                )

            host_state, lease_revoked_at, run_epoch = connection.execute(
                sa.text(
                    "SELECT host.state, lease.revoked_at, run.lease_epoch "
                    "FROM host_sessions host JOIN execution_leases lease "
                    "ON lease.tenant_id = host.tenant_id AND lease.host_session_id = host.id "
                    "JOIN employee_runs run ON run.tenant_id = lease.tenant_id "
                    "AND run.id = lease.run_id "
                    "WHERE host.id = :host_id AND run.id = :run_id"
                ),
                {"host_id": seeded_authority["host"].id, "run_id": current_run.id},
            ).one()
            assert host_state == "ACTIVE"
            assert lease_revoked_at is None
            assert run_epoch == current_lease.epoch
        finally:
            transaction.rollback()


def test_stale_lease_and_distinct_stale_cas_are_rejected(
    live_engine: Engine, seeded_authority: dict[str, object]
) -> None:
    from mate_kernel.runtime.contracts import (
        RuntimeCommand,
        StaleLease,
        StateVersionConflict,
    )
    from mate_tech_orchestrator.runtime.repository import RuntimeRepository

    seeded_run = seeded_authority["run"]
    lease = seeded_authority["lease"]
    with live_engine.begin() as connection:
        principal = verified_principal(connection)
        repository = RuntimeRepository(connection)
        with pytest.raises(StaleLease):
            repository.transition_run(
                run_id=seeded_run.id,
                expected_state_version=0,
                command=RuntimeCommand(
                    kind="cancel",
                    idempotency_key=f"stale-lease-{uuid4().hex}",
                    lease_epoch=lease.epoch + 1,
                ),
                principal=principal,
            )
        with pytest.raises(StateVersionConflict):
            repository.transition_run(
                run_id=seeded_run.id,
                expected_state_version=9,
                command=RuntimeCommand(
                    kind="cancel",
                    idempotency_key=f"stale-cas-{uuid4().hex}",
                    lease_epoch=lease.epoch,
                ),
                principal=principal,
            )


def test_run_creation_cannot_expand_work_item_or_employee_version_authority(
    live_engine: Engine, seeded_authority: dict[str, object]
) -> None:
    from mate_tech_orchestrator.runtime.repository import (
        ArtifactDependencyMismatch,
        RuntimeRepository,
    )

    session = seeded_authority["session"]
    item = seeded_authority["item"]
    version = seeded_authority["version"]
    instance = seeded_authority["instance"]
    assignment = seeded_authority["assignment"]
    with live_engine.begin() as connection:
        principal = verified_principal(connection)
        with pytest.raises(
            ArtifactDependencyMismatch, match="WorkItem|employee version"
        ):
            RuntimeRepository(connection).create_run(
                run_key=f"expanded-run-{uuid4().hex}",
                business_session_id=session.id,
                work_item_id=item.id,
                employee_instance_id=instance.id,
                employee_version_id=version.id,
                employee_version_digest=version.digest,
                assignment_id=assignment.id,
                assignment_digest=assignment.digest,
                ontology_digest="3" * 64,
                model_policy_digest="f" * 64,
                knowledge_policy_digest=version.knowledge_policy_digest,
                memory_policy_digest=version.memory_policy_digest,
                capability_catalog_digest=version.capability_catalog_digest,
                configuration_digest="8" * 64,
                scopes=frozenset({"admin"}),
                budget=item.budget + 1,
                deadline=item.deadline + timedelta(minutes=1),
                idempotency_key=f"expanded-run-{uuid4().hex}",
                principal=principal,
            )


def test_run_rejects_scope_outside_published_version_capabilities(
    live_engine: Engine, seeded_authority: dict[str, object]
) -> None:
    from mate_tech_orchestrator.runtime.repository import (
        ArtifactDependencyMismatch,
        RuntimeRepository,
    )

    session = seeded_authority["session"]
    version = seeded_authority["version"]
    instance = seeded_authority["instance"]
    assignment = seeded_authority["assignment"]
    now = seeded_authority["now"]
    with live_engine.begin() as connection:
        principal = verified_principal(connection)
        repository = RuntimeRepository(connection)
        item = repository.create_work_item(
            business_session_id=session.id,
            work_item_key=f"capability-bound-{uuid4().hex}",
            scopes=frozenset({"admin"}),
            budget=10,
            deadline=now + timedelta(minutes=15),
            idempotency_key=f"capability-bound-{uuid4().hex}",
            principal=principal,
        )
        with pytest.raises(ArtifactDependencyMismatch, match="capabilit"):
            repository.create_run(
                run_key=f"capability-bound-run-{uuid4().hex}",
                business_session_id=session.id,
                work_item_id=item.id,
                employee_instance_id=instance.id,
                employee_version_id=version.id,
                employee_version_digest=version.digest,
                assignment_id=assignment.id,
                assignment_digest=assignment.digest,
                ontology_digest="3" * 64,
                model_policy_digest=version.model_policy_digest,
                knowledge_policy_digest=version.knowledge_policy_digest,
                memory_policy_digest=version.memory_policy_digest,
                capability_catalog_digest=version.capability_catalog_digest,
                configuration_digest="8" * 64,
                scopes=item.scopes,
                budget=item.budget,
                deadline=item.deadline,
                idempotency_key=f"capability-bound-run-{uuid4().hex}",
                principal=principal,
            )


def test_run_rejects_employee_instance_other_than_work_item_assignment(
    live_engine: Engine, seeded_authority: dict[str, object]
) -> None:
    from mate_platform.employee_control.repository import EmployeeControlRepository
    from mate_tech_orchestrator.runtime.repository import (
        ArtifactDependencyMismatch,
        RuntimeRepository,
    )

    version = seeded_authority["version"]
    original_instance = seeded_authority["instance"]
    now = seeded_authority["now"]
    with live_engine.begin() as connection:
        alternate = verified_principal(
            connection, human_id=HUMAN_A_ALT_2, employee_id=EMPLOYEE_A_ALT_2
        )
        employees = EmployeeControlRepository(connection)
        suffix = uuid4().hex
        alternate_instance = employees.create_instance(
            employee_id=str(EMPLOYEE_A_ALT_2),
            employee_subject_id=EMPLOYEE_A_ALT_2,
            employee_version_id=version.id,
            employee_version_digest=version.digest,
            idempotency_key=f"alternate-instance-{suffix}",
            principal=alternate,
        )
        alternate_control = seed_control_plane_authority(
            connection,
            principal=alternate,
            employee_instance_id=alternate_instance.id,
        )
        alternate_assignment = employees.assign(
            assignment_key=f"alternate-assignment-{suffix}",
            employee_instance_id=alternate_instance.id,
            user_context_projection=alternate_control["projection"],
            delegation_grant_id=alternate_control["delegation_grant_id"],
            delegation_grant_digest=alternate_control["delegation_grant_digest"],
            relationship_fact_id=alternate_control["relationship_fact_id"],
            relationship_fact_digest=alternate_control["relationship_fact_digest"],
            idempotency_key=f"alternate-assignment-{suffix}",
            principal=alternate,
        )
        repository = RuntimeRepository(connection)
        session = repository.create_business_session(
            session_key=f"alternate-session-{suffix}",
            user_context_projection_digest=alternate_control["projection"].digest,
            idempotency_key=f"alternate-session-{suffix}",
            principal=alternate,
        )
        item = repository.create_work_item(
            business_session_id=session.id,
            work_item_key=f"alternate-work-{suffix}",
            assigned_employee_instance_id=original_instance.id,
            scopes=frozenset({"orders.read"}),
            budget=10,
            deadline=now + timedelta(minutes=15),
            idempotency_key=f"alternate-work-{suffix}",
            principal=alternate,
        )
        with pytest.raises(ArtifactDependencyMismatch, match="assigned"):
            repository.create_run(
                run_key=f"alternate-run-{suffix}",
                business_session_id=session.id,
                work_item_id=item.id,
                employee_instance_id=alternate_instance.id,
                employee_version_id=version.id,
                employee_version_digest=version.digest,
                assignment_id=alternate_assignment.id,
                assignment_digest=alternate_assignment.digest,
                ontology_digest="3" * 64,
                model_policy_digest=version.model_policy_digest,
                knowledge_policy_digest=version.knowledge_policy_digest,
                memory_policy_digest=version.memory_policy_digest,
                capability_catalog_digest=version.capability_catalog_digest,
                configuration_digest="8" * 64,
                scopes=item.scopes,
                budget=item.budget,
                deadline=item.deadline,
                idempotency_key=f"alternate-run-{suffix}",
                principal=alternate,
            )


@pytest.mark.parametrize(
    ("terminal", "delegation_chain"),
    [
        (False, ["forged-ancestor"]),
        (True, None),
    ],
)
def test_database_subrun_guard_rejects_nonexact_chain_and_terminal_parent(
    live_engine: Engine,
    seeded_authority: dict[str, object],
    terminal: bool,
    delegation_chain: list[str] | None,
) -> None:
    from mate_tech_orchestrator.runtime.repository import RuntimeRepository

    run = seeded_authority["run"]
    version = seeded_authority["version"]
    with live_engine.begin() as connection:
        principal = verified_principal(connection)
        repository = RuntimeRepository(connection)
        with repository.transaction(principal):
            if terminal:
                connection.execute(
                    sa.text(
                        "UPDATE employee_runs SET state = 'FAILED', state_version = state_version + 1, "
                        "updated_by = :actor WHERE tenant_id = :tenant_id AND id = :run_id"
                    ),
                    {
                        "actor": principal.human_id,
                        "tenant_id": principal.tenant_id,
                        "run_id": run.id,
                    },
                )
            chain = delegation_chain or [run.employee_id]
            with (
                pytest.raises(sa.exc.DBAPIError, match="SubRun"),
                connection.begin_nested(),
            ):
                identifier = uuid4()
                connection.execute(
                    sa.text(
                        "INSERT INTO sub_runs "
                        "(id, tenant_id, natural_key, root_run_id, parent_run_id, employee_id, "
                        "employee_version_id, employee_version_digest, scopes, budget, deadline, "
                        "delegation_chain, delegation_depth, idempotency_operation, idempotency_key, "
                        "fact_digest, created_by, updated_by) VALUES "
                        "(:id, :tenant_id, :natural_key, :root_id, :parent_id, :employee_id, "
                        ":version_id, :version_digest, '[\"orders.read\"]'::jsonb, 1, :deadline, "
                        "CAST(:chain AS jsonb), 1, 'delegate', :key, :digest, :actor, :actor)"
                    ),
                    {
                        "id": identifier,
                        "tenant_id": principal.tenant_id,
                        "natural_key": f"direct-{identifier}",
                        "root_id": run.id,
                        "parent_id": run.id,
                        "employee_id": "delegated-employee",
                        "version_id": version.id,
                        "version_digest": version.digest,
                        "deadline": run.deadline - timedelta(minutes=1),
                        "chain": json.dumps(chain),
                        "key": f"direct-{identifier}",
                        "digest": "d" * 64,
                        "actor": principal.human_id,
                    },
                )


def test_artifact_dependencies_are_digest_bound_and_rows_are_immutable(
    live_engine: Engine, seeded_authority: dict[str, object]
) -> None:
    from mate_kernel.artifact.contracts import ArtifactEnvelope, DecisionRecord
    from mate_tech_orchestrator.runtime.repository import ArtifactCoreRepository

    run = seeded_authority["run"]
    session = seeded_authority["session"]
    item = seeded_authority["item"]
    now = seeded_authority["now"]
    artifact = ArtifactEnvelope.issue(
        tenant_id=str(TENANT_A),
        artifact_id=uuid4(),
        run_id=run.id,
        business_session_id=session.id,
        work_item_id=item.id,
        employee_version_digest=run.employee_version_digest,
        ontology_digest=run.ontology_digest,
        payload={"result": "bounded"},
        evidence_digests=("c" * 64,),
        created_at=now,
    )
    with live_engine.begin() as connection:
        principal = verified_principal(connection)
        stored = ArtifactCoreRepository(connection).put_artifact(
            artifact,
            idempotency_key=f"artifact-{artifact.artifact_id}",
            principal=principal,
        )
        assert stored.digest == artifact.digest
        decision = DecisionRecord.issue(
            tenant_id=run.tenant_id,
            decision_id=uuid4(),
            artifact_digest=artifact.digest,
            decision="ACCEPTED",
            decided_by=run.human_id,
            evidence_digests=artifact.evidence_digests,
            created_at=now,
        )
        decision_key = f"decision-{uuid4().hex}"
        first_decision = ArtifactCoreRepository(connection).put_decision(
            decision, idempotency_key=decision_key, principal=principal
        )
        replayed_decision = ArtifactCoreRepository(connection).put_decision(
            decision, idempotency_key=decision_key, principal=principal
        )
        assert replayed_decision.digest == first_decision.digest

    with (
        pytest.raises(sa.exc.DBAPIError, match="permission denied"),
        live_engine.begin() as connection,
    ):
        connection.exec_driver_sql(f"SET LOCAL app.tenant_id = '{TENANT_A}'")
        connection.exec_driver_sql(
            f"SET LOCAL app.principal_id = '{principal.human_id}'"
        )
        connection.exec_driver_sql(f"SET LOCAL app.correlation_id = '{uuid4()}'")
        connection.exec_driver_sql("SET LOCAL ROLE metaplatform_runtime_app")
        connection.execute(
            sa.text("UPDATE artifacts SET payload = '{}'::jsonb WHERE id = :id"),
            {"id": artifact.artifact_id},
        )


def test_decision_owner_rejects_evidence_not_bound_to_artifact(
    live_engine: Engine, seeded_authority: dict[str, object]
) -> None:
    """A DecisionRecord cannot point at evidence absent from its Artifact."""

    from mate_kernel.artifact.contracts import ArtifactEnvelope, DecisionRecord
    from mate_tech_orchestrator.runtime.repository import (
        ArtifactCoreRepository,
        ArtifactDependencyMismatch,
    )

    run = seeded_authority["run"]
    session = seeded_authority["session"]
    item = seeded_authority["item"]
    now = seeded_authority["now"]
    artifact = ArtifactEnvelope.issue(
        tenant_id=str(TENANT_A),
        artifact_id=uuid4(),
        run_id=run.id,
        business_session_id=session.id,
        work_item_id=item.id,
        employee_version_digest=run.employee_version_digest,
        ontology_digest=run.ontology_digest,
        payload={"result": "decision-evidence-bound"},
        evidence_digests=("c" * 64,),
        created_at=now,
    )
    decision = DecisionRecord.issue(
        tenant_id=run.tenant_id,
        decision_id=uuid4(),
        artifact_digest=artifact.digest,
        decision="ACCEPTED",
        decided_by=run.human_id,
        evidence_digests=("d" * 64,),
        created_at=now,
    )

    with live_engine.begin() as connection:
        principal = verified_principal(connection)
        repository = ArtifactCoreRepository(connection)
        repository.put_artifact(
            artifact,
            idempotency_key=f"artifact-{artifact.artifact_id}",
            principal=principal,
        )
        with pytest.raises(
            ArtifactDependencyMismatch,
            match="Decision evidence is not bound to Artifact",
        ):
            repository.put_decision(
                decision,
                idempotency_key=f"decision-{decision.decision_id}",
                principal=principal,
            )


def test_action_plan_replays_same_key_and_approval_must_match_action_and_run(
    live_engine: Engine, seeded_authority: dict[str, object]
) -> None:
    from mate_kernel.artifact.contracts import ActionPlan, ApprovalRecord
    from mate_tech_orchestrator.runtime.repository import (
        ArtifactCoreRepository,
        ArtifactDependencyMismatch,
    )

    run = seeded_authority["run"]
    now = seeded_authority["now"]
    plan = ActionPlan.issue(
        tenant_id=run.tenant_id,
        action_plan_id=uuid4(),
        run_id=run.id,
        action_version_digest=run.employee_version_digest,
        parameters={"operation": "bounded"},
        evidence_digest=run.ontology_digest,
        data_snapshot_digest=run.configuration_digest,
        expires_at=now + timedelta(minutes=30),
        created_at=now,
    )
    key = f"action-replay-{uuid4().hex}"
    with live_engine.begin() as connection:
        principal = verified_principal(connection)
        artifacts = ArtifactCoreRepository(connection)
        first = artifacts.put_action_plan(
            plan, idempotency_key=key, principal=principal
        )
        replay = artifacts.put_action_plan(
            plan, idempotency_key=key, principal=principal
        )
        assert replay.digest == first.digest
        mismatched = ApprovalRecord.issue(
            tenant_id=run.tenant_id,
            approval_id=uuid4(),
            action_plan_digest=plan.digest,
            parameter_digest="f" * 64,
            evidence_digest=plan.evidence_digest,
            data_snapshot_digest=plan.data_snapshot_digest,
            policy_version_digest=run.model_policy_digest,
            approved_by=run.human_id,
            allowed_uses=1,
            expires_at=now + timedelta(minutes=20),
            created_at=now,
        )
        with pytest.raises(ArtifactDependencyMismatch, match="Approval.*ActionPlan"):
            artifacts.put_approval(
                mismatched,
                idempotency_key=f"mismatched-approval-{uuid4().hex}",
                principal=principal,
            )
        approved = ApprovalRecord.issue(
            tenant_id=run.tenant_id,
            approval_id=uuid4(),
            action_plan_digest=plan.digest,
            parameter_digest=plan.parameter_digest,
            evidence_digest=plan.evidence_digest,
            data_snapshot_digest=plan.data_snapshot_digest,
            policy_version_digest=run.model_policy_digest,
            approved_by=run.human_id,
            allowed_uses=1,
            expires_at=now + timedelta(minutes=20),
            created_at=now,
        )
        approval_key = f"approval-replay-{uuid4().hex}"
        first_approval = artifacts.put_approval(
            approved, idempotency_key=approval_key, principal=principal
        )
        replayed_approval = artifacts.put_approval(
            approved, idempotency_key=approval_key, principal=principal
        )
        assert replayed_approval.digest == first_approval.digest


def test_approval_rejects_same_human_with_a_different_employee_subject(
    live_engine: Engine, seeded_authority: dict[str, object]
) -> None:
    """An approval must remain bound to the Run's dual-subject employee."""

    from mate_kernel.artifact.contracts import ActionPlan, ApprovalRecord
    from mate_tech_orchestrator.runtime.repository import (
        ArtifactCoreRepository,
        ArtifactDependencyMismatch,
    )

    run = seeded_authority["run"]
    now = seeded_authority["now"]
    action = ActionPlan.issue(
        tenant_id=run.tenant_id,
        action_plan_id=uuid4(),
        run_id=run.id,
        action_version_digest=run.employee_version_digest,
        parameters={"operation": "dual-subject-bound"},
        evidence_digest=run.ontology_digest,
        data_snapshot_digest=run.configuration_digest,
        expires_at=now + timedelta(minutes=30),
        created_at=now,
    )
    approval = ApprovalRecord.issue(
        tenant_id=run.tenant_id,
        approval_id=uuid4(),
        action_plan_digest=action.digest,
        parameter_digest=action.parameter_digest,
        evidence_digest=action.evidence_digest,
        data_snapshot_digest=action.data_snapshot_digest,
        policy_version_digest=run.model_policy_digest,
        approved_by=run.human_id,
        allowed_uses=1,
        expires_at=now + timedelta(minutes=20),
        created_at=now,
    )

    with live_engine.begin() as connection:
        original = verified_principal(connection)
        repository = ArtifactCoreRepository(connection)
        repository.put_action_plan(
            action,
            idempotency_key=f"dual-subject-action-{uuid4().hex}",
            principal=original,
        )

    with live_engine.begin() as connection:
        different_employee = verified_principal(
            connection,
            human_id=HUMAN_A,
            employee_id=EMPLOYEE_A_ALT,
        )
        with pytest.raises(
            ArtifactDependencyMismatch,
            match="Approval.*ActionPlan|employee subject",
        ):
            ArtifactCoreRepository(connection).put_approval(
                approval,
                idempotency_key=f"dual-subject-approval-{uuid4().hex}",
                principal=different_employee,
            )


def test_approval_replay_rechecks_the_current_employee_subject(
    live_engine: Engine, seeded_authority: dict[str, object]
) -> None:
    """Idempotent Approval replay cannot bypass the dual-subject fence."""

    from mate_kernel.artifact.contracts import ActionPlan, ApprovalRecord
    from mate_tech_orchestrator.runtime.repository import (
        ArtifactCoreRepository,
        ArtifactDependencyMismatch,
    )

    run = seeded_authority["run"]
    now = seeded_authority["now"]
    action = ActionPlan.issue(
        tenant_id=run.tenant_id,
        action_plan_id=uuid4(),
        run_id=run.id,
        action_version_digest=run.employee_version_digest,
        parameters={"operation": "dual-subject-replay"},
        evidence_digest=run.ontology_digest,
        data_snapshot_digest=run.configuration_digest,
        expires_at=now + timedelta(minutes=30),
        created_at=now,
    )
    approval = ApprovalRecord.issue(
        tenant_id=run.tenant_id,
        approval_id=uuid4(),
        action_plan_digest=action.digest,
        parameter_digest=action.parameter_digest,
        evidence_digest=action.evidence_digest,
        data_snapshot_digest=action.data_snapshot_digest,
        policy_version_digest=run.model_policy_digest,
        approved_by=run.human_id,
        allowed_uses=1,
        expires_at=now + timedelta(minutes=20),
        created_at=now,
    )
    key = f"dual-subject-replay-{uuid4().hex}"

    with live_engine.begin() as connection:
        original = verified_principal(connection)
        repository = ArtifactCoreRepository(connection)
        repository.put_action_plan(
            action,
            idempotency_key=f"dual-subject-replay-action-{uuid4().hex}",
            principal=original,
        )
        repository.put_approval(approval, idempotency_key=key, principal=original)

    with live_engine.begin() as connection:
        different_employee = verified_principal(
            connection,
            human_id=HUMAN_A,
            employee_id=EMPLOYEE_A_ALT,
        )
        with pytest.raises(
            ArtifactDependencyMismatch,
            match="Approval replay.*dual subject",
        ):
            ArtifactCoreRepository(connection).put_approval(
                approval,
                idempotency_key=key,
                principal=different_employee,
            )


def test_success_receipt_requires_fenced_side_effect_transition_and_replays(
    live_engine: Engine, database_url: str, seeded_authority: dict[str, object]
) -> None:
    import hmac

    from mate_kernel.artifact.contracts import (
        ActionPlan,
        ApprovalRecord,
        canonical_content_digest,
    )
    from mate_tech_orchestrator.repositories.sql_store import (
        ExecutorOutcomeAssertion,
        ExecutorOutcomeAssertionValidator,
        RuntimeRepositoryAuthorityError,
    )
    from mate_tech_orchestrator.runtime.repository import (
        ArtifactCoreRepository,
        ExecutorOutcomeRepository,
    )

    run = seeded_authority["run"]
    lease = seeded_authority["lease"]
    now = seeded_authority["now"]
    action = ActionPlan.issue(
        tenant_id=run.tenant_id,
        action_plan_id=uuid4(),
        run_id=run.id,
        action_version_digest=run.employee_version_digest,
        parameters={"operation": "side-effect", "effect": "order.confirm"},
        evidence_digest=run.ontology_digest,
        data_snapshot_digest=run.configuration_digest,
        expires_at=now + timedelta(minutes=30),
        created_at=now,
    )
    approval = ApprovalRecord.issue(
        tenant_id=run.tenant_id,
        approval_id=uuid4(),
        action_plan_digest=action.digest,
        parameter_digest=action.parameter_digest,
        evidence_digest=action.evidence_digest,
        data_snapshot_digest=action.data_snapshot_digest,
        policy_version_digest=run.model_policy_digest,
        approved_by=run.human_id,
        allowed_uses=1,
        expires_at=now + timedelta(minutes=20),
        created_at=now,
    )
    key = f"effect-{uuid4().hex}"
    with live_engine.begin() as connection:
        principal = verified_principal(connection)
        repository = ArtifactCoreRepository(connection)
        repository.put_action_plan(
            action, idempotency_key=f"action-{key}", principal=principal
        )
        repository.put_approval(
            approval, idempotency_key=f"approval-{key}", principal=principal
        )
        with pytest.raises(RuntimeRepositoryAuthorityError):
            repository.record_execution_outcome(
                run_id=run.id,
                lease=lease,
                action_plan_digest=action.digest,
                approval_digest=approval.digest,
                status="SUCCEEDED",
                effect_reference="unverified",
                occurred_at=now,
                executor_outcome_digest="c" * 64,
                idempotency_key=key,
                principal=principal,
            )

    def reserve(_: int) -> object:
        with live_engine.begin() as connection:
            principal = verified_principal(connection)
            return ArtifactCoreRepository(connection).reserve_execution(
                run_id=run.id,
                lease=lease,
                action_plan_digest=action.digest,
                approval_digest=approval.digest,
                ttl=timedelta(minutes=5),
                idempotency_key=key,
                principal=principal,
            )

    with ThreadPoolExecutor(max_workers=2) as executor:
        reservations = list(executor.map(reserve, range(2)))
    assert reservations[0].id == reservations[1].id
    assert sum(reservation.acquired for reservation in reservations) == 1
    reservation = reservations[0]
    with live_engine.connect() as connection:
        transaction = connection.begin()
        try:
            with pytest.raises(sa.exc.DBAPIError, match="permission denied"):
                principal = verified_principal(connection)
                connection.exec_driver_sql("SET LOCAL ROLE metaplatform_runtime_app")
                connection.execute(
                    sa.text(
                        "UPDATE side_effect_ledger SET state = 'OUTCOME_RECORDED', "
                        "state_version = 1, executor_outcome_digest = :digest, "
                        "outcome_status = 'SUCCEEDED', effect_reference = 'forged', "
                        "outcome_occurred_at = CURRENT_TIMESTAMP, updated_by = :actor "
                        "WHERE tenant_id = :tenant_id AND id = :id"
                    ),
                    {
                        "digest": "c" * 64,
                        "actor": principal.human_id,
                        "tenant_id": principal.tenant_id,
                        "id": reservation.id,
                    },
                )
        finally:
            transaction.rollback()
    outcome_time = datetime.now(UTC)

    outcome_payload = {
        "audience": AUTH_AUDIENCE,
        "issuer": AUTH_ISSUER,
        "reservation_id": str(reservation.id),
        "reservation_digest": reservation.reservation_digest,
        "tenant_id": str(reservation.tenant_id),
        "run_id": str(reservation.run_id),
        "lease_id": str(reservation.lease_id),
        "host_session_id": str(reservation.host_session_id),
        "lease_epoch": reservation.lease_epoch,
        "executor_id": str(seeded_authority["host"].connector_instance_id),
        "status": "SUCCEEDED",
        "effect_reference": "orders/42/confirmation",
        "occurred_at": outcome_time.isoformat().replace("+00:00", "Z"),
    }
    outcome_digest = canonical_content_digest(
        "executor-outcome", "1.0", outcome_payload
    )
    signature_payload = {**outcome_payload, "outcome_digest": outcome_digest}
    signature = hmac.digest(
        AUTH_KEY,
        json.dumps(signature_payload, sort_keys=True, separators=(",", ":")).encode(),
        "sha256",
    )
    assertion = ExecutorOutcomeAssertion(
        issuer=AUTH_ISSUER,
        audience=AUTH_AUDIENCE,
        reservation_id=reservation.id,
        reservation_digest=reservation.reservation_digest,
        tenant_id=reservation.tenant_id,
        run_id=reservation.run_id,
        lease_id=reservation.lease_id,
        host_session_id=reservation.host_session_id,
        lease_epoch=reservation.lease_epoch,
        executor_id=seeded_authority["host"].connector_instance_id,
        status="SUCCEEDED",
        effect_reference="orders/42/confirmation",
        occurred_at=outcome_time,
        outcome_digest=outcome_digest,
        signature=signature,
    )
    outcome_parameters = {
        "reservation_id": assertion.reservation_id,
        "reservation_digest": assertion.reservation_digest,
        "tenant_id": assertion.tenant_id,
        "run_id": assertion.run_id,
        "lease_id": assertion.lease_id,
        "host_id": assertion.host_session_id,
        "epoch": assertion.lease_epoch,
        "status": assertion.status,
        "effect_reference": assertion.effect_reference,
        "occurred_at": assertion.occurred_at,
        "outcome_digest": assertion.outcome_digest,
    }
    outcome_sql = sa.text(
        "SELECT public.runtime_record_executor_outcome("
        ":reservation_id, :reservation_digest, :tenant_id, :run_id, "
        ":lease_id, :host_id, :epoch, :status, :effect_reference, "
        ":occurred_at, :outcome_digest)"
    )

    # The old overload authenticated only SET ROLE plus caller-authored fields.
    with live_engine.connect() as connection:
        transaction = connection.begin()
        try:
            connection.exec_driver_sql("SET LOCAL ROLE metaplatform_runtime_executor")
            with pytest.raises(sa.exc.DBAPIError, match="does not exist"):
                connection.execute(
                    sa.text(
                        "SELECT public.runtime_record_executor_outcome("
                        ":reservation_id, :reservation_digest, :tenant_id, :run_id, "
                        ":lease_id, :host_id, :epoch, :executor_id, :status, "
                        ":effect_reference, :occurred_at, :outcome_digest, :issuer, :audience)"
                    ),
                    {
                        **outcome_parameters,
                        "executor_id": assertion.executor_id,
                        "issuer": assertion.issuer,
                        "audience": assertion.audience,
                    },
                )
        finally:
            transaction.rollback()

    # Merely assuming the group role from another login is not executor proof.
    with live_engine.connect() as connection:
        transaction = connection.begin()
        try:
            connection.exec_driver_sql("SET LOCAL ROLE metaplatform_runtime_executor")
            with pytest.raises(sa.exc.DBAPIError, match="dedicated executor login"):
                connection.execute(outcome_sql, outcome_parameters)
        finally:
            transaction.rollback()

    validator = ExecutorOutcomeAssertionValidator(
        trusted_issuer=AUTH_ISSUER,
        trusted_audience=AUTH_AUDIENCE,
        verification_key=AUTH_KEY,
    )
    outcome = validator.validate(assertion)
    forged_login = f"metaplatform_executor_{uuid4().hex}"
    with authority_login_connection(
        live_engine,
        database_url,
        authority_role="metaplatform_runtime_executor",
        login_name=forged_login,
    ) as connection:
        connection.exec_driver_sql("SET LOCAL ROLE metaplatform_runtime_executor")
        with (
            pytest.raises(sa.exc.DBAPIError, match="does not own HostSession"),
            connection.begin_nested(),
        ):
            connection.execute(outcome_sql, outcome_parameters)

    executor_login = f"metaplatform_executor_{assertion.executor_id.hex}"
    with authority_login_connection(
        live_engine,
        database_url,
        authority_role="metaplatform_runtime_executor",
        login_name=executor_login,
    ) as connection:
        connection.exec_driver_sql("SET LOCAL ROLE metaplatform_runtime_executor")
        with (
            pytest.raises(sa.exc.DBAPIError, match="canonical content"),
            connection.begin_nested(),
        ):
            connection.execute(
                outcome_sql,
                outcome_parameters | {"outcome_digest": "f" * 64},
            )
        recorded = ExecutorOutcomeRepository(connection).record(outcome=outcome)
    assert recorded.state == "OUTCOME_RECORDED"
    with live_engine.connect() as connection:
        transaction = connection.begin()
        try:
            principal = verified_principal(connection)
            set_runtime_context(connection, principal)
            connection.exec_driver_sql("SET LOCAL ROLE metaplatform_runtime_app")
            with pytest.raises(sa.exc.DBAPIError, match="does not exist"):
                connection.execute(
                    sa.text(
                        "SELECT public.runtime_complete_execution("
                        ":reservation_id, :receipt_id, :receipt_digest)"
                    ),
                    {
                        "reservation_id": reservation.id,
                        "receipt_id": uuid4(),
                        "receipt_digest": "f" * 64,
                    },
                )
        finally:
            transaction.rollback()
    with live_engine.connect() as connection:
        transaction = connection.begin()
        try:
            with pytest.raises(sa.exc.DBAPIError, match="permission denied"):
                principal = verified_principal(connection)
                connection.exec_driver_sql("SET LOCAL ROLE metaplatform_runtime_app")
                connection.execute(
                    sa.text(
                        "INSERT INTO execution_receipts "
                        "(id, tenant_id, natural_key, digest, action_plan_digest, approval_digest, "
                        "status, effect_reference, occurred_at, idempotency_operation, idempotency_key, "
                        "fact_digest, created_at, created_by, updated_by) VALUES "
                        "(:id, :tenant_id, :key, :digest, :action, :approval, 'SUCCEEDED', "
                        ":effect, :occurred_at, 'effect', :key, :digest, CURRENT_TIMESTAMP, :actor, :actor)"
                    ),
                    {
                        "id": uuid4(),
                        "tenant_id": principal.tenant_id,
                        "key": reservation.idempotency_key,
                        "digest": "d" * 64,
                        "action": reservation.action_plan_digest,
                        "approval": reservation.approval_digest,
                        "effect": outcome.effect_reference,
                        "occurred_at": outcome.occurred_at,
                        "actor": principal.human_id,
                    },
                )
        finally:
            transaction.rollback()
    with live_engine.begin() as connection:
        principal = verified_principal(connection)
        first = ArtifactCoreRepository(connection).complete_execution(
            reservation_id=reservation.id, principal=principal
        )
    with live_engine.begin() as connection:
        principal = verified_principal(connection)
        replay = ArtifactCoreRepository(connection).complete_execution(
            reservation_id=reservation.id, principal=principal
        )
        stored_digest, stored_fact_digest = connection.execute(
            sa.text(
                "SELECT digest, fact_digest FROM execution_receipts WHERE id = :id"
            ),
            {"id": first.receipt_id},
        ).one()
    expected_receipt_digest = canonical_content_digest(
        "execution-receipt", "1.0", first.digest_payload()
    )
    assert replay.digest == first.digest
    assert (
        first.digest == stored_digest == stored_fact_digest == expected_receipt_digest
    )

    with (
        pytest.raises(sa.exc.DBAPIError, match="immutable"),
        live_engine.begin() as connection,
    ):
        connection.exec_driver_sql(f"SET LOCAL app.tenant_id = '{TENANT_A}'")
        connection.exec_driver_sql(
            f"SET LOCAL app.principal_id = '{principal.human_id}'"
        )
        connection.exec_driver_sql(f"SET LOCAL app.correlation_id = '{uuid4()}'")
        connection.execute(
            sa.text(
                "UPDATE execution_receipts SET effect_reference = 'tamper' "
                "WHERE digest = :digest"
            ),
            {"digest": first.digest},
        )
