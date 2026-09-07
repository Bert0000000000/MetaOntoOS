"""Static and SQL-shape contracts for the Runtime WorkItem authority migration."""

from __future__ import annotations

import hashlib
import importlib.util
import json
import os
import re
from collections.abc import Iterator
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Any

import pytest
import sqlalchemy as sa
from alembic.config import Config
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey
from mate_tech_db.maintenance_rollback import verify_maintenance_rollback_attestation
from sqlalchemy import Engine
from sqlalchemy.engine import make_url

from alembic import command

BACKEND_ROOT = Path(__file__).resolve().parents[2]
PROJECT_ROOT = BACKEND_ROOT.parent
REVISION_PATH = (
    BACKEND_ROOT
    / "alembic"
    / "versions"
    / "0017_runtime_work_item_priority_dependency_v1.py"
)
CHAIN_PATH = PROJECT_ROOT / "acceptance" / "release" / "v1" / "migration-chain.yaml"
SOURCE_REVISION = "0017_runtime_work_item_priority_dependency_v1"
TARGET_REVISION = "0016_control_plane_outbox_retry_v1"
LIVE_DATABASE_ENV = "METAPLATFORM_0017_ROLLBACK_DATABASE_URL"
DEPLOYMENT_ROLES = (
    "metaplatform_control_plane_app",
    "metaplatform_runtime_app",
    "metaplatform_runtime_executor",
    "metaplatform_runtime_maintenance",
    "metaplatform_artifact_content_owner",
    "metaplatform_artifact_content_writer",
    "metaplatform_artifact_storage_worker",
    "metaplatform_artifact_policy_reader",
    "metaplatform_control_approval_owner",
    "metaplatform_control_fence_owner",
    "metaplatform_control_plane_storage",
    "metaplatform_control_database_executor",
    "metaplatform_policy_attestor",
    "metaplatform_control_plane_projection_owner",
    "metaplatform_order_insight_app",
    "metaplatform_order_public_probe",
)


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


def _config(url: sa.engine.URL) -> Config:
    config = Config(str(BACKEND_ROOT / "alembic.ini"))
    config.set_main_option("script_location", str(BACKEND_ROOT / "alembic"))
    config.set_main_option("sqlalchemy.url", url.render_as_string(hide_password=False))
    config.set_main_option("path_separator", "os")
    return config


@pytest.fixture(scope="module")
def rollback_database() -> Iterator[Engine]:
    raw_url = os.getenv(LIVE_DATABASE_ENV)
    if raw_url is None:
        pytest.skip(f"{LIVE_DATABASE_ENV} not provided")
    url = make_url(raw_url)
    assert url.host == "127.0.0.1" and url.port and url.port != 5432
    assert url.database is not None and re.fullmatch(
        r"metaplatform_0017_rollback_[a-f0-9]{8}", url.database
    )
    assert url.username == "postgres"
    engine = sa.create_engine(url, pool_size=1, max_overflow=0)
    try:
        with engine.begin() as connection:
            for role in DEPLOYMENT_ROLES:
                if not connection.execute(
                    sa.text("SELECT EXISTS (SELECT 1 FROM pg_roles WHERE rolname=:role)"),
                    {"role": role},
                ).scalar_one():
                    connection.exec_driver_sql(
                        f"CREATE ROLE {role} NOLOGIN NOSUPERUSER NOCREATEDB "
                        "NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS"
                    )
        command.upgrade(_config(url), SOURCE_REVISION)
        yield engine
    finally:
        engine.dispose()


def _head(database: Engine) -> str:
    with database.connect() as connection:
        return str(
            connection.exec_driver_sql(
                "SELECT version_num FROM public.alembic_version"
            ).scalar_one()
        )


def _ensure_source_head(database: Engine) -> None:
    if _head(database) != SOURCE_REVISION:
        command.upgrade(_config(database.url), SOURCE_REVISION)


def _object_exists(database: Engine, name: str) -> bool:
    with database.connect() as connection:
        return bool(
            connection.execute(
                sa.text("SELECT to_regclass(:name) IS NOT NULL"), {"name": name}
            ).scalar_one()
        )


def test_revision_remains_registered_after_0016() -> None:
    module = _module()
    assert module.revision == "0017_runtime_work_item_priority_dependency_v1"
    assert module.down_revision == "0016_control_plane_outbox_retry_v1"
    chain = json.loads(CHAIN_PATH.read_text(encoding="utf-8"))
    entry = next(item for item in chain["migrations"] if item["revision"] == module.revision)
    assert entry["down_revision"] == module.down_revision
    assert any(
        item["down_revision"] == module.revision
        for item in chain["migrations"]
    )
    assert "table:work_item_dependencies" in entry["owned_objects"]
    assert "column:work_items.priority" in entry["owned_objects"]
    assert {
        "constraint:maintenance_rollback_attestations_revision_pair_check",
        "constraint:maintenance_rollback_attestation_receipts_payload_digest_uq",
        "table:maintenance_rollback_attestation_receipts",
        "function:runtime_guard_maintenance_rollback_receipt",
        "function:runtime_record_maintenance_rollback_attestation",
        "function:runtime_assert_maintenance_rollback_attestation",
        "function:runtime_consume_maintenance_rollback_attestation",
    } <= set(entry["owned_objects"])
    assert "one-time" in entry["rollback"]
    assert "consumed" in entry["replay"]
    assert "cross-version retained audit authority" in entry["compatibility"]


def test_upgrade_adds_normal_priority_without_rewriting_0003() -> None:
    trace = _trace("upgrade")
    source = REVISION_PATH.read_text(encoding="utf-8")
    assert "0003_runtime_employee_artifact_core_v1" not in source
    assert "create type public.work_item_priority" in trace.sql
    assert "add column if not exists priority" in trace.sql
    assert "'normal'" in trace.sql
    assert "alter column priority set default 'normal'" in trace.sql


def test_retained_receipt_does_not_own_the_attestation_table_lifecycle() -> None:
    sql = " ".join(_trace("upgrade").sql.split())
    receipt_ddl = sql.split(
        "create table if not exists public.maintenance_rollback_attestation_receipts",
        1,
    )[1].split("alter table public.maintenance_rollback_attestation_receipts", 1)[0]
    assert "references public.maintenance_rollback_attestations" not in receipt_ddl
    assert (
        "drop constraint if exists "
        "maintenance_rollback_attestation_receipts_attestation_id_fkey"
    ) in sql
    assert (
        "constraint maintenance_rollback_attestation_receipts_payload_digest_uq "
        "unique (attestation_payload_digest)"
    ) in sql
    assert "receipt.attestation_payload_digest=a.payload_digest" in sql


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


def test_downgrade_is_quiescence_fenced_and_removes_only_0017_runtime_objects() -> None:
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
    assert "drop table public.maintenance_rollback_attestation_receipts" not in sql
    assert sql.index(
        "select public.runtime_consume_maintenance_rollback_attestation"
    ) < sql.index("drop table if exists public.work_item_dependencies")


def test_empty_downgrade_without_valid_attestation_refuses_before_drop(
    rollback_database: Engine,
) -> None:
    """An empty 0017 ledger is not itself authorization for destructive down."""
    _ensure_source_head(rollback_database)
    assert _object_exists(rollback_database, "public.work_item_dependencies")

    with pytest.raises(Exception, match="attestation"):
        command.downgrade(_config(rollback_database.url), TARGET_REVISION)

    assert _head(rollback_database) == SOURCE_REVISION
    assert _object_exists(rollback_database, "public.work_item_dependencies")


def test_empty_downgrade_accepts_only_current_signed_0017_attestation(
    rollback_database: Engine,
) -> None:
    """The deployment verifier and database seam jointly authorize 0017 down."""
    _ensure_source_head(rollback_database)
    verifier_role = "metaplatform_0017_rollback_verifier"
    verifier_password = "0017-disposable-verifier-only"
    with rollback_database.begin() as connection:
        connection.exec_driver_sql(f"DROP ROLE IF EXISTS {verifier_role}")
        connection.exec_driver_sql(
            f"CREATE ROLE {verifier_role} LOGIN PASSWORD '{verifier_password}' "
            "NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS"
        )
        connection.exec_driver_sql(
            f"GRANT metaplatform_control_database_executor TO {verifier_role}"
        )
    verifier = sa.create_engine(
        rollback_database.url.set(username=verifier_role, password=verifier_password),
        pool_size=1,
        max_overflow=0,
    )
    private_key = Ed25519PrivateKey.generate()
    issuer = "deployment-rollback-verifier"
    key_id = "rollback-key-2026-09"
    issued_at = datetime.now(UTC) - timedelta(seconds=1)
    expires_at = issued_at + timedelta(minutes=5)
    try:
        with verifier.connect() as connection:
            connection.exec_driver_sql("SET ROLE metaplatform_control_database_executor")
            function_acl = connection.exec_driver_sql(
                "SELECT pg_get_userbyid(p.proowner), "
                "EXISTS (SELECT 1 FROM aclexplode(COALESCE("
                "p.proacl, acldefault('f', p.proowner))) acl "
                "WHERE acl.grantee=0 AND acl.privilege_type='EXECUTE'), "
                "has_function_privilege('metaplatform_control_database_executor', "
                "p.oid, 'EXECUTE') FROM pg_proc p WHERE p.oid = "
                "to_regprocedure('public.runtime_assert_maintenance_rollback_attestation(text,text)')"
            ).one()
            assert function_acl == (
                "metaplatform_control_fence_owner",
                False,
                True,
            )
            acl_digest = str(
                connection.exec_driver_sql(
                    "SELECT public.runtime_current_maintenance_acl_digest()"
                ).scalar_one()
            )
        payload = {
            "schema_version": "1.0",
            "kind": "MAINTENANCE_ROLLBACK_ATTESTATION",
            "source_revision": SOURCE_REVISION,
            "target_revision": TARGET_REVISION,
            "database_identity": str(rollback_database.url.database),
            "topology": "connected-private",
            "environment": "disposable",
            "manifest_digest": "a" * 64,
            "migration_receipt_digest": "b" * 64,
            "quiescence_digest": "c" * 64,
            "storage_inventory_digest": "d" * 64,
            "backup_reconciliation_digest": "e" * 64,
            "retained_acl_digest": acl_digest,
            "issuer_id": issuer,
            "signing_key_id": key_id,
            "nonce": "nonce-0017-valid",
            "issued_at": issued_at.isoformat().replace("+00:00", "Z"),
            "expires_at": expires_at.isoformat().replace("+00:00", "Z"),
        }
        canonical = json.dumps(
            payload, ensure_ascii=False, sort_keys=True, separators=(",", ":")
        )
        signature = private_key.sign(canonical.encode("utf-8"))
        verified = verify_maintenance_rollback_attestation(
            payload,
            signature,
            private_key.public_key(),
            now=issued_at + timedelta(milliseconds=100),
            database_identity=str(rollback_database.url.database),
            source_revision=SOURCE_REVISION,
            target_revision=TARGET_REVISION,
            topology="connected-private",
            environment="disposable",
            issuer_id=issuer,
            signing_key_id=key_id,
        )

        wrong_database_payload = {
            **payload,
            "database_identity": "not-the-current-database",
            "nonce": "nonce-0017-wrong-database",
        }
        wrong_database_canonical = json.dumps(
            wrong_database_payload,
            ensure_ascii=False,
            sort_keys=True,
            separators=(",", ":"),
        )
        wrong_database_signature = private_key.sign(
            wrong_database_canonical.encode("utf-8")
        )
        wrong_database_verified = verify_maintenance_rollback_attestation(
            wrong_database_payload,
            wrong_database_signature,
            private_key.public_key(),
            now=issued_at + timedelta(milliseconds=100),
            database_identity="not-the-current-database",
            source_revision=SOURCE_REVISION,
            target_revision=TARGET_REVISION,
            topology="connected-private",
            environment="disposable",
            issuer_id=issuer,
            signing_key_id=key_id,
        )
        with verifier.connect() as connection:
            connection.exec_driver_sql("SET ROLE metaplatform_control_database_executor")
            with pytest.raises(Exception, match="payload invalid"):
                connection.execute(
                    sa.text(
                        "SELECT public.runtime_record_maintenance_rollback_attestation("
                        "CAST(:payload AS jsonb), :canonical, :payload_digest, "
                        ":signature_digest, :key_id, :issuer, :verified_at, "
                        ":source_revision, :target_revision)"
                    ),
                    {
                        "payload": wrong_database_canonical,
                        "canonical": wrong_database_canonical,
                        "payload_digest": wrong_database_verified.payload_digest,
                        "signature_digest": wrong_database_verified.signature_digest,
                        "key_id": key_id,
                        "issuer": issuer,
                        "verified_at": issued_at + timedelta(milliseconds=100),
                        "source_revision": SOURCE_REVISION,
                        "target_revision": TARGET_REVISION,
                    },
                )

        expired_issued_at = issued_at - timedelta(minutes=10)
        expired_payload = {
            **payload,
            "nonce": "nonce-0017-expired",
            "issued_at": expired_issued_at.isoformat().replace("+00:00", "Z"),
            "expires_at": (expired_issued_at + timedelta(minutes=1))
            .isoformat()
            .replace("+00:00", "Z"),
        }
        expired_canonical = json.dumps(
            expired_payload,
            ensure_ascii=False,
            sort_keys=True,
            separators=(",", ":"),
        )
        expired_signature = private_key.sign(expired_canonical.encode("utf-8"))
        with verifier.connect() as connection:
            connection.exec_driver_sql("SET ROLE metaplatform_control_database_executor")
            with pytest.raises(Exception, match="deadline invalid"):
                connection.execute(
                    sa.text(
                        "SELECT public.runtime_record_maintenance_rollback_attestation("
                        "CAST(:payload AS jsonb), :canonical, :payload_digest, "
                        ":signature_digest, :key_id, :issuer, :verified_at, "
                        ":source_revision, :target_revision)"
                    ),
                    {
                        "payload": expired_canonical,
                        "canonical": expired_canonical,
                        "payload_digest": hashlib.sha256(
                            expired_canonical.encode("utf-8")
                        ).hexdigest(),
                        "signature_digest": hashlib.sha256(
                            expired_signature
                        ).hexdigest(),
                        "key_id": key_id,
                        "issuer": issuer,
                        "verified_at": expired_issued_at
                        + timedelta(milliseconds=100),
                        "source_revision": SOURCE_REVISION,
                        "target_revision": TARGET_REVISION,
                    },
                )
        with verifier.begin() as connection:
            connection.exec_driver_sql("SET ROLE metaplatform_control_database_executor")
            attestation_id = connection.execute(
                sa.text(
                    "SELECT public.runtime_record_maintenance_rollback_attestation("
                    "CAST(:payload AS jsonb), :canonical, :payload_digest, "
                    ":signature_digest, :key_id, :issuer, :verified_at, "
                    ":source_revision, :target_revision)"
                ),
                {
                    "payload": canonical,
                    "canonical": canonical,
                    "payload_digest": verified.payload_digest,
                    "signature_digest": verified.signature_digest,
                    "key_id": key_id,
                    "issuer": issuer,
                    "verified_at": issued_at + timedelta(milliseconds=100),
                    "source_revision": SOURCE_REVISION,
                    "target_revision": TARGET_REVISION,
                },
            ).scalar_one()
            assert attestation_id is not None
            connection.execute(
                sa.text(
                    "SELECT public.runtime_assert_maintenance_rollback_attestation("
                    ":source_revision, :target_revision)"
                ),
                {
                    "source_revision": SOURCE_REVISION,
                    "target_revision": TARGET_REVISION,
                },
            )

        with rollback_database.begin() as connection:
            connection.exec_driver_sql(
                "UPDATE public.alembic_version SET version_num = "
                "'0016_control_plane_outbox_retry_v1'"
            )
        try:
            with verifier.connect() as connection:
                connection.exec_driver_sql(
                    "SET ROLE metaplatform_control_database_executor"
                )
                with pytest.raises(Exception, match="attestation"):
                    connection.execute(
                        sa.text(
                            "SELECT public.runtime_assert_maintenance_rollback_attestation("
                            ":source_revision, :target_revision)"
                        ),
                        {
                            "source_revision": SOURCE_REVISION,
                            "target_revision": TARGET_REVISION,
                        },
                    )
        finally:
            with rollback_database.begin() as connection:
                connection.exec_driver_sql(
                    "UPDATE public.alembic_version SET version_num = "
                    "'0017_runtime_work_item_priority_dependency_v1'"
                )

        with rollback_database.begin() as connection:
            connection.exec_driver_sql(
                "GRANT INSERT ON TABLE public.user_profiles "
                "TO metaplatform_control_plane_app"
            )
        try:
            with verifier.connect() as connection:
                connection.exec_driver_sql(
                    "SET ROLE metaplatform_control_database_executor"
                )
                with pytest.raises(Exception, match="attestation"):
                    connection.execute(
                        sa.text(
                            "SELECT public.runtime_assert_maintenance_rollback_attestation("
                            ":source_revision, :target_revision)"
                        ),
                        {
                            "source_revision": SOURCE_REVISION,
                            "target_revision": TARGET_REVISION,
                        },
                    )
        finally:
            with rollback_database.begin() as connection:
                connection.exec_driver_sql(
                    "REVOKE INSERT ON TABLE public.user_profiles "
                    "FROM metaplatform_control_plane_app"
                )

        command.downgrade(_config(rollback_database.url), TARGET_REVISION)
        assert _head(rollback_database) == TARGET_REVISION
        assert not _object_exists(
            rollback_database, "public.work_item_dependencies"
        )
        with rollback_database.connect() as connection:
            stored_pair = connection.execute(
                sa.text(
                    "SELECT source_revision, target_revision "
                    "FROM public.maintenance_rollback_attestations "
                    "WHERE attestation_id=:attestation_id"
                ),
                {"attestation_id": attestation_id},
            ).one()
            assert stored_pair == (SOURCE_REVISION, TARGET_REVISION)
            receipt = connection.execute(
                sa.text(
                    "SELECT attestation_id, source_revision, target_revision "
                    "FROM public.maintenance_rollback_attestation_receipts "
                    "WHERE attestation_id=:attestation_id"
                ),
                {"attestation_id": attestation_id},
            ).one()
            assert receipt == (
                attestation_id,
                SOURCE_REVISION,
                TARGET_REVISION,
            )
            constraints = {
                row[0]: row[1]
                for row in connection.exec_driver_sql(
                    "SELECT conname, pg_get_constraintdef(oid) "
                    "FROM pg_constraint WHERE conrelid = "
                    "'public.maintenance_rollback_attestations'::regclass"
                )
            }
            assert (
                "maintenance_rollback_attestations_revision_pair_check"
                in constraints
            )
            assert (
                "maintenance_rollback_attestations_source_revision_check"
                not in constraints
            )
            assert (
                "maintenance_rollback_attestations_target_revision_check"
                not in constraints
            )
            assert connection.exec_driver_sql(
                "SELECT to_regprocedure("
                "'public.runtime_assert_maintenance_rollback_attestation(text,text)') "
                "IS NULL"
            ).scalar_one()
            with pytest.raises(Exception, match="0003b rollback requires"):
                connection.exec_driver_sql(
                    "SELECT public.runtime_assert_maintenance_rollback_attestation()"
                )

        with rollback_database.connect() as connection:
            with pytest.raises(Exception, match="receipts are immutable"):
                connection.execute(
                    sa.text(
                        "UPDATE public.maintenance_rollback_attestation_receipts "
                        "SET consumed_by='forged' WHERE attestation_id=:attestation_id"
                    ),
                    {"attestation_id": attestation_id},
                )
            connection.rollback()

        # 0003b owns and eventually drops the attestation table.  The retained
        # 0017 receipt must remain readable without blocking that deeper
        # downgrade.  Roll the DDL back so this test can continue to exercise
        # 0017 replay against the same audit history.
        with rollback_database.connect() as connection:
            transaction = connection.begin()
            try:
                assert connection.exec_driver_sql(
                    "SELECT count(*) FROM pg_constraint "
                    "WHERE conrelid="
                    "'public.maintenance_rollback_attestation_receipts'::regclass "
                    "AND contype='f'"
                ).scalar_one() == 0
                connection.exec_driver_sql(
                    "DROP TABLE public.maintenance_rollback_attestations"
                )
                assert connection.execute(
                    sa.text(
                        "SELECT count(*) FROM "
                        "public.maintenance_rollback_attestation_receipts "
                        "WHERE attestation_id=:attestation_id"
                    ),
                    {"attestation_id": attestation_id},
                ).scalar_one() == 1
            finally:
                transaction.rollback()

        command.upgrade(_config(rollback_database.url), SOURCE_REVISION)
        with verifier.begin() as connection:
            connection.exec_driver_sql("SET ROLE metaplatform_control_database_executor")
            replayed_id = connection.execute(
                sa.text(
                    "SELECT public.runtime_record_maintenance_rollback_attestation("
                    "CAST(:payload AS jsonb), :canonical, :payload_digest, "
                    ":signature_digest, :key_id, :issuer, :verified_at, "
                    ":source_revision, :target_revision)"
                ),
                {
                    "payload": canonical,
                    "canonical": canonical,
                    "payload_digest": verified.payload_digest,
                    "signature_digest": verified.signature_digest,
                    "key_id": key_id,
                    "issuer": issuer,
                    "verified_at": issued_at + timedelta(milliseconds=100),
                    "source_revision": SOURCE_REVISION,
                    "target_revision": TARGET_REVISION,
                },
            ).scalar_one()
            assert replayed_id == attestation_id

        changed_payload = {**payload, "manifest_digest": "9" * 64}
        changed_canonical = json.dumps(
            changed_payload,
            ensure_ascii=False,
            sort_keys=True,
            separators=(",", ":"),
        )
        changed_signature = private_key.sign(changed_canonical.encode("utf-8"))
        changed_verified = verify_maintenance_rollback_attestation(
            changed_payload,
            changed_signature,
            private_key.public_key(),
            now=issued_at + timedelta(milliseconds=100),
            database_identity=str(rollback_database.url.database),
            source_revision=SOURCE_REVISION,
            target_revision=TARGET_REVISION,
            topology="connected-private",
            environment="disposable",
            issuer_id=issuer,
            signing_key_id=key_id,
        )
        with verifier.connect() as connection:
            connection.exec_driver_sql("SET ROLE metaplatform_control_database_executor")
            with pytest.raises(Exception, match="nonce reuse"):
                connection.execute(
                    sa.text(
                        "SELECT public.runtime_record_maintenance_rollback_attestation("
                        "CAST(:payload AS jsonb), :canonical, :payload_digest, "
                        ":signature_digest, :key_id, :issuer, :verified_at, "
                        ":source_revision, :target_revision)"
                    ),
                    {
                        "payload": changed_canonical,
                        "canonical": changed_canonical,
                        "payload_digest": changed_verified.payload_digest,
                        "signature_digest": changed_verified.signature_digest,
                        "key_id": key_id,
                        "issuer": issuer,
                        "verified_at": issued_at + timedelta(milliseconds=100),
                        "source_revision": SOURCE_REVISION,
                        "target_revision": TARGET_REVISION,
                    },
                )

        with pytest.raises(Exception, match="attestation"):
            command.downgrade(_config(rollback_database.url), TARGET_REVISION)
        assert _head(rollback_database) == SOURCE_REVISION
        assert _object_exists(rollback_database, "public.work_item_dependencies")
    finally:
        verifier.dispose()
        with rollback_database.begin() as connection:
            connection.exec_driver_sql(f"DROP ROLE IF EXISTS {verifier_role}")


def test_replay_is_idempotent_and_does_not_use_runtime_ddl_or_memory_authority() -> None:
    source = REVISION_PATH.read_text(encoding="utf-8").lower()
    sql = _trace("upgrade").sql
    assert "if not exists" in sql
    assert "create_all" not in source
    assert "insert into public.work_item_dependencies" not in source
    assert "in-memory" not in source
