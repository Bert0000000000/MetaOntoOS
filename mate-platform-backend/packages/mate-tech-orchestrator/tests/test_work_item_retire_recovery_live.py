"""Disposable PostgreSQL recovery and rollback evidence for WorkItem retire."""

from __future__ import annotations

import hashlib
import json
from datetime import UTC, datetime, timedelta
from uuid import uuid4

import pytest
import sqlalchemy as sa
from conftest import _alembic_config, verified_principal
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey
from mate_tech_orchestrator.runtime.repository import RuntimeRepository
from sqlalchemy import Engine

from alembic import command


def _record_signed_rollback_attestation(live_engine: Engine) -> None:
    source_revision = "0018_runtime_work_item_lifecycle_v1"
    target_revision = "0017_runtime_work_item_priority_dependency_v1"
    verifier_role = f"metaplatform_0018_rollback_{uuid4().hex[:12]}"
    verifier_password = f"rollback-{uuid4().hex}"
    verifier = None
    try:
        with live_engine.connect().execution_options(
            isolation_level="AUTOCOMMIT"
        ) as connection:
            connection.exec_driver_sql(
                f'CREATE ROLE "{verifier_role}" LOGIN PASSWORD \'{verifier_password}\' '
                "NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT "
                "NOREPLICATION NOBYPASSRLS"
            )
            connection.exec_driver_sql(
                f'GRANT metaplatform_control_database_executor TO "{verifier_role}"'
            )
        verifier = sa.create_engine(
            live_engine.url.set(username=verifier_role, password=verifier_password)
        )
        issued_at = datetime.now(UTC) - timedelta(seconds=1)
        expires_at = issued_at + timedelta(minutes=5)
        private_key = Ed25519PrivateKey.generate()
        issuer = "work-item-retire-recovery"
        signing_key_id = "work-item-retire-recovery-key"
        with verifier.connect() as connection:
            connection.exec_driver_sql(
                "SET ROLE metaplatform_control_database_executor"
            )
            acl_digest = str(
                connection.execute(
                    sa.text("SELECT public.runtime_current_maintenance_acl_digest()")
                ).scalar_one()
            )
        payload = {
            "schema_version": "1.0",
            "kind": "MAINTENANCE_ROLLBACK_ATTESTATION",
            "source_revision": source_revision,
            "target_revision": target_revision,
            "database_identity": str(live_engine.url.database),
            "topology": "connected-private",
            "environment": "disposable",
            "manifest_digest": "a" * 64,
            "migration_receipt_digest": "b" * 64,
            "quiescence_digest": "c" * 64,
            "storage_inventory_digest": "d" * 64,
            "backup_reconciliation_digest": "e" * 64,
            "retained_acl_digest": acl_digest,
            "issuer_id": issuer,
            "signing_key_id": signing_key_id,
            "nonce": f"nonce-{uuid4().hex}",
            "issued_at": issued_at.isoformat().replace("+00:00", "Z"),
            "expires_at": expires_at.isoformat().replace("+00:00", "Z"),
        }
        canonical = json.dumps(payload, sort_keys=True, separators=(",", ":"))
        signature = private_key.sign(canonical.encode("utf-8"))
        payload_digest = hashlib.sha256(canonical.encode("utf-8")).hexdigest()
        signature_digest = hashlib.sha256(signature).hexdigest()
        with verifier.begin() as connection:
            connection.exec_driver_sql(
                "SET ROLE metaplatform_control_database_executor"
            )
            connection.execute(
                sa.text(
                    "SELECT public.runtime_record_work_item_lifecycle_rollback_attestation("
                    "CAST(:payload AS jsonb), :canonical, :payload_digest, "
                    ":signature_digest, :key_id, :issuer, :verified_at, "
                    ":source_revision, :target_revision)"
                ),
                {
                    "payload": canonical,
                    "canonical": canonical,
                    "payload_digest": payload_digest,
                    "signature_digest": signature_digest,
                    "key_id": signing_key_id,
                    "issuer": issuer,
                    "verified_at": issued_at + timedelta(milliseconds=100),
                    "source_revision": source_revision,
                    "target_revision": target_revision,
                },
            )
    finally:
        if verifier is not None:
            verifier.dispose()
        with live_engine.connect().execution_options(
            isolation_level="AUTOCOMMIT"
        ) as connection:
            connection.exec_driver_sql(f'DROP ROLE IF EXISTS "{verifier_role}"')


def test_0018_populated_downgrade_refuses_then_replays_and_recovers(
    live_engine: Engine, seeded_authority: dict[str, object]
) -> None:
    """A populated ledger cannot be discarded, while an empty rollback replays.

    The test is intentionally scoped to the disposable PostgreSQL fixture.  It
    proves the migration's failure-closed rollback boundary, transaction
    preservation after refusal, an empty downgrade/re-upgrade, and recovery of
    the WorkItem lifecycle command path after the schema is replayed.
    """

    session = seeded_authority["session"]
    now = seeded_authority["now"]
    database_config = _alembic_config(
        live_engine.url.render_as_string(hide_password=False)
    )

    with live_engine.begin() as connection:
        principal = verified_principal(connection)
        repository = RuntimeRepository(connection)
        item = repository.create_work_item(
            business_session_id=session.id,
            work_item_key=f"retire-recovery-{uuid4().hex}",
            scopes=frozenset({"orders.read"}),
            budget=10,
            deadline=now + timedelta(hours=1),
            idempotency_key=f"retire-recovery-create-{uuid4().hex}",
            principal=principal,
        )
        report = repository.get_work_item_impact(item.id, principal)
        cancelled = repository.retire_work_item(
            action="cancel",
            work_item_id=item.id,
            expected_state_version=item.state_version,
            impact_report_digest=report.impact_report_digest,
            idempotency_key=f"retire-recovery-cancel-{uuid4().hex}",
            principal=principal,
        )
        assert cancelled.state == "CANCELLED"
        assert connection.execute(
            sa.text(
                "SELECT count(*) FROM work_item_lifecycle_commands "
                "WHERE work_item_id = :work_item_id"
            ),
            {"work_item_id": item.id},
        ).scalar_one() == 1

    with pytest.raises(Exception, match="0018 downgrade refused"):
        command.downgrade(
            database_config,
            "0017_runtime_work_item_priority_dependency_v1",
        )

    with live_engine.connect() as connection:
        assert connection.execute(
            sa.text("SELECT version_num FROM alembic_version")
        ).scalar_one() == "0018_runtime_work_item_lifecycle_v1"
        assert connection.execute(
            sa.text(
                "SELECT count(*) FROM work_item_lifecycle_commands "
                "WHERE work_item_id = :work_item_id"
            ),
            {"work_item_id": item.id},
        ).scalar_one() == 1

    _record_signed_rollback_attestation(live_engine)

    # This is a disposable database only.  TRUNCATE bypasses row mutation
    # triggers so the migration's empty-ledger rollback path can be exercised
    # without pretending that production lifecycle facts are deletable.
    with live_engine.begin() as connection:
        connection.execute(sa.text("TRUNCATE TABLE work_item_lifecycle_commands"))

    command.downgrade(
        database_config,
        "0017_runtime_work_item_priority_dependency_v1",
    )
    with live_engine.connect() as connection:
        assert connection.execute(
            sa.text("SELECT version_num FROM alembic_version")
        ).scalar_one() == "0017_runtime_work_item_priority_dependency_v1"
        assert connection.execute(
            sa.text("SELECT to_regclass('public.work_item_lifecycle_commands')")
        ).scalar_one() is None
        parent_attestation_constraints = str(
            connection.execute(
                sa.text(
                    "SELECT coalesce(string_agg(pg_get_constraintdef(oid), '|'), '') "
                    "FROM pg_constraint "
                    "WHERE conrelid = 'public.maintenance_rollback_attestations'::regclass"
                )
            ).scalar_one()
        )
        parent_receipt_constraints = str(
            connection.execute(
                sa.text(
                    "SELECT coalesce(string_agg(pg_get_constraintdef(oid), '|'), '') "
                    "FROM pg_constraint "
                    "WHERE conrelid = 'public.maintenance_rollback_attestation_receipts'::regclass"
                )
            ).scalar_one()
        )
        assert "0018_runtime_work_item_lifecycle_v1" not in parent_attestation_constraints
        assert "0018_runtime_work_item_lifecycle_v1" not in parent_receipt_constraints
        assert connection.execute(
            sa.text(
                "SELECT count(*) FROM work_item_lifecycle_rollback_receipts "
                "WHERE source_revision = '0018_runtime_work_item_lifecycle_v1'"
            )
        ).scalar_one() == 1

    command.upgrade(database_config, "0018_runtime_work_item_lifecycle_v1")
    with live_engine.connect() as connection:
        assert connection.execute(
            sa.text("SELECT version_num FROM alembic_version")
        ).scalar_one() == "0018_runtime_work_item_lifecycle_v1"
        principal = verified_principal(connection)
        repository = RuntimeRepository(connection)
        recovered_report = repository.get_work_item_impact(item.id, principal)
        recovered = repository.retire_work_item(
            action="archive",
            work_item_id=item.id,
            expected_state_version=cancelled.state_version,
            impact_report_digest=recovered_report.impact_report_digest,
            idempotency_key=f"retire-recovery-archive-{uuid4().hex}",
            principal=principal,
        )
        assert recovered.state == "ARCHIVED"
        assert connection.execute(
            sa.text(
                "SELECT result_state FROM work_item_lifecycle_commands "
                "WHERE work_item_id = :work_item_id"
            ),
            {"work_item_id": item.id},
        ).scalar_one() == "ARCHIVED"
        evidence_count = connection.execute(
            sa.text(
                "SELECT count(*) FROM runtime_outbox runtime_event "
                "JOIN audit_events audit "
                "ON audit.audit_event_id = runtime_event.audit_event_id "
                "JOIN outbox_events outbox "
                "ON outbox.outbox_event_id = runtime_event.outbox_event_id "
                "WHERE runtime_event.tenant_id = :tenant_id "
                "AND runtime_event.resource_table = 'work_items' "
                "AND runtime_event.resource_id = :work_item_id"
            ),
            {"tenant_id": item.tenant_id, "work_item_id": item.id},
        ).scalar_one()
        assert evidence_count == 3
