from __future__ import annotations

import importlib.util
from concurrent.futures import ThreadPoolExecutor
from dataclasses import replace
from datetime import timedelta
from typing import Any
from uuid import uuid4

import pytest
import sqlalchemy as sa
from conftest import (
    AUTH_AUDIENCE,
    AUTH_ISSUER,
    AUTH_KEY,
    BACKEND_ROOT,
    TENANT_A,
    TENANT_B,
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


def test_artifact_dependencies_are_digest_bound_and_rows_are_immutable(
    live_engine: Engine, seeded_authority: dict[str, object]
) -> None:
    from mate_kernel.artifact.contracts import ArtifactEnvelope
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
            sa.text("UPDATE artifacts SET payload = '{}'::jsonb WHERE id = :id"),
            {"id": artifact.artifact_id},
        )
