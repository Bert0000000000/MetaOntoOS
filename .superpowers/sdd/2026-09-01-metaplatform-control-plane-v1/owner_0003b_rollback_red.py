"""Disposable PostgreSQL RED for the planned 0003b rollback/replay contract.

This suite intentionally exercises only a task-owned PostgreSQL container.  It
does not create a 0003b revision, fabricate an owner-issued fact, or treat a
missing source/head as a successful no-op.  The populated case uses a real
deployment LOGIN mapped to the planned Artifact reader role as the active
consumer condition that must make a downgrade refuse atomically.  The empty
case is the disposable maintenance lane: a future migration must drop and
replay its own additions while retaining the 31 legacy CP app INSERT denials.

The current repository has no 0003b source, so the prerequisite assertions are
expected to stay RED until the real migration and signed maintenance path are
implemented.
"""

from __future__ import annotations

import json
import os
import re
from collections.abc import Iterator
from datetime import UTC, datetime, timedelta
from pathlib import Path

import pytest
import sqlalchemy as sa
from alembic import command
from alembic.config import Config
from alembic.script import ScriptDirectory
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey
from mate_tech_db.maintenance_rollback import verify_maintenance_rollback_attestation
from owner_0003b_live_red import CP_ROLE, CP_TABLES, TABLES
from sqlalchemy import Engine
from sqlalchemy.engine import make_url

ROOT = Path(__file__).resolve().parents[3]
VERSIONS = ROOT / "mate-platform-backend/alembic/versions"
MIGRATION = VERSIONS / "0003b_control_approval_owner_v1.py"
BASE = "0003a_control_seam_canonical_v1"
TARGET = "0003b_control_approval_owner_v1"
READER_ROLE = "metaplatform_artifact_policy_reader"

# The runner provisions these deployment roles only inside its disposable DB.
# They are prerequisites for the real migration, not evidence of migration
# success and not a replacement for role creation in production deployment.
DEPLOYMENT_ROLES = (
    CP_ROLE,
    "metaplatform_runtime_app",
    "metaplatform_runtime_executor",
    "metaplatform_runtime_maintenance",
    "metaplatform_artifact_content_owner",
    "metaplatform_control_approval_owner",
    "metaplatform_artifact_content_writer",
    "metaplatform_artifact_storage_worker",
    READER_ROLE,
    "metaplatform_policy_attestor",
    "metaplatform_control_plane_storage",
    "metaplatform_control_database_executor",
    "metaplatform_control_fence_owner",
)


def _config(url: sa.engine.URL) -> Config:
    config = Config(str(ROOT / "mate-platform-backend/alembic.ini"))
    config.set_main_option("script_location", str(ROOT / "mate-platform-backend/alembic"))
    config.set_main_option("sqlalchemy.url", url.render_as_string(hide_password=False))
    config.set_main_option("path_separator", "os")
    return config


@pytest.fixture(scope="module")
def database() -> Iterator[Engine]:
    """Migrate only the exact runner-marked disposable database."""
    suffix = os.environ.get("METAPLATFORM_0003B_RED_SUFFIX", "")
    assert re.fullmatch(r"[a-f0-9]{32}", suffix), "dedicated rollback runner marker required"
    url = make_url(os.environ["METAPLATFORM_0003B_RED_DATABASE_URL"])
    assert url.host == "127.0.0.1" and url.port and url.port != 5432
    assert url.database == "metaplatform_0003b_red_" + suffix
    assert url.username == "postgres" and url.password is None
    engine = sa.create_engine(url, pool_size=1, max_overflow=0)
    try:
        with engine.begin() as con:
            marker = con.exec_driver_sql(
                "SELECT shobj_description(oid,'pg_database') FROM pg_database "
                "WHERE datname=current_database()"
            ).scalar_one()
            assert marker == "codex-0003b-live-red:" + suffix, "database marker mismatch"
            for role in DEPLOYMENT_ROLES:
                con.exec_driver_sql(
                    f"CREATE ROLE {role} NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE "
                    "NOINHERIT NOREPLICATION NOBYPASSRLS"
                )
        config = _config(url)
        command.upgrade(config, BASE)
        revisions = {item.revision for item in ScriptDirectory.from_config(config).walk_revisions()}
        if TARGET in revisions:
            command.upgrade(config, TARGET)
        yield engine
    finally:
        engine.dispose()


def _require_target(database: Engine) -> None:
    assert MIGRATION.is_file(), (
        "ROLLBACK_RED_SOURCE_ABSENT: planned 0003b migration source is absent; "
        "rollback/replay is NOT_EXERCISED"
    )
    config = _config(database.url)
    revisions = {item.revision for item in ScriptDirectory.from_config(config).walk_revisions()}
    assert TARGET in revisions, (
        "ROLLBACK_RED_HEAD_ABSENT: planned 0003b revision is not in the Alembic script graph; "
        "rollback/replay is NOT_EXERCISED"
    )
    with database.connect() as con:
        assert con.exec_driver_sql("SELECT version_num FROM alembic_version").scalar_one() == TARGET, (
            "ROLLBACK_RED_HEAD_NOT_TARGET: disposable DB did not upgrade to 0003b"
        )


def _cp_insert_privileges(database: Engine) -> dict[str, bool]:
    with database.connect() as con:
        return {
            table: bool(
                con.execute(
                    sa.text(
                        "SELECT has_table_privilege(:role,:table,'INSERT') "
                        "OR has_any_column_privilege(:role,:table,'INSERT')"
                    ),
                    {"role": CP_ROLE, "table": "public." + table},
                ).scalar_one()
            )
            for table in CP_TABLES
        }


def _object_presence(database: Engine) -> dict[str, bool]:
    with database.connect() as con:
        return {
            table: bool(
                con.execute(
                    sa.text("SELECT to_regclass(:name) IS NOT NULL"),
                    {"name": "public." + table},
                ).scalar_one()
            )
            for table in TABLES
        }


def _head(database: Engine) -> str:
    with database.connect() as con:
        return str(con.exec_driver_sql("SELECT version_num FROM alembic_version").scalar_one())


def _set_forged_rollback_guc(database: Engine) -> None:
    """Install only a disposable forged setting; it is never an authority."""
    database_name = database.url.database
    assert database_name is not None and re.fullmatch(r"[a-z0-9_]+", database_name)
    with database.begin() as con:
        con.exec_driver_sql(
            f"ALTER DATABASE {database_name} SET metaplatform.rollback_attestation "
            "= 'forged-signed-maintenance-attestation-v1'"
        )


def _reset_forged_rollback_guc(database: Engine) -> None:
    database_name = database.url.database
    assert database_name is not None and re.fullmatch(r"[a-z0-9_]+", database_name)
    with database.begin() as con:
        con.exec_driver_sql(f"ALTER DATABASE {database_name} RESET metaplatform.rollback_attestation")


def test_0003b_source_and_target_head_are_explicit_prerequisites(database: Engine) -> None:
    """A missing source/head must fail RED, never become an empty success."""
    _require_target(database)


def test_populated_downgrade_refuses_atomically(database: Engine) -> None:
    """An active real owner consumer must leave head/facts/ACLs unchanged."""
    _require_target(database)
    before_head = _head(database)
    before_tables = _object_presence(database)
    before_acl = _cp_insert_privileges(database)
    suffix = os.environ["METAPLATFORM_0003B_RED_SUFFIX"]
    probe = "rollback_consumer_" + suffix
    with database.begin() as con:
        con.exec_driver_sql(
            f"CREATE ROLE {probe} LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE "
            "NOINHERIT NOREPLICATION NOBYPASSRLS"
        )
        con.exec_driver_sql(f"GRANT {READER_ROLE} TO {probe}")
    try:
        with pytest.raises(Exception) as refusal:
            command.downgrade(_config(database.url), BASE)
        message = str(refusal.value).lower()
        assert any(token in message for token in ("populated", "active", "refus", "quiesc", "rollback")), (
            "ROLLBACK_RED_WRONG_FAILURE: downgrade failed without an explicit populated/active refusal; "
            f"actual={message!r}"
        )
        assert _head(database) == before_head == TARGET, "ROLLBACK_RED_HEAD_MUTATED"
        assert _object_presence(database) == before_tables, "ROLLBACK_RED_FACTS_OR_GUARDS_MUTATED"
        assert _cp_insert_privileges(database) == before_acl, "ROLLBACK_RED_CP_INSERT_ACL_MUTATED"
    finally:
        with database.begin() as con:
            con.exec_driver_sql(f"DROP ROLE IF EXISTS {probe}")


def test_empty_downgrade_without_maintenance_attestation_refuses_atomically(database: Engine) -> None:
    """An empty DB still needs signed maintenance proof before destructive down."""
    _require_target(database)
    before_head = _head(database)
    before_acl = _cp_insert_privileges(database)
    assert len(before_acl) == 31, "ROLLBACK_RED_CP_ALLOWLIST_SIZE_CHANGED"
    assert not any(before_acl.values()), "ROLLBACK_RED_CP_INSERT_DENIALS_NOT_INSTALLED_BEFORE_ATTESTATION_CHECK"

    # Deliberately provide no signed quiescence, storage inventory, release
    # manifest, GUC, or environment assertion.  The migration must fail closed
    # rather than interpreting an empty catalog as authorization to downgrade.
    try:
        with pytest.raises(Exception) as refusal:
            command.downgrade(_config(database.url), BASE)
        message = str(refusal.value).lower()
        assert any(
            token in message for token in ("maintenance", "attest", "signature", "quiesc", "manifest", "refus")
        ), (
            "ROLLBACK_RED_MISSING_MAINTENANCE_FENCE: downgrade failed without an explicit "
            f"maintenance-attestation refusal; actual={message!r}"
        )
        assert _head(database) == before_head == TARGET, "ROLLBACK_RED_HEAD_MUTATED_WITHOUT_ATTESTATION"
        assert _cp_insert_privileges(database) == before_acl, (
            "ROLLBACK_RED_CP_INSERT_ACL_MUTATED_WITHOUT_ATTESTATION"
        )
    finally:
        # Keep the shared module fixture at 0003b for the replay case.  This is
        # cleanup only; it is never treated as evidence of a valid rollback.
        if _head(database) == BASE:
            command.upgrade(_config(database.url), TARGET)


def test_forged_rollback_guc_does_not_authorize_empty_downgrade(database: Engine) -> None:
    """A session/database GUC is not deployment-signed rollback authority."""
    _require_target(database)
    before_head = _head(database)
    before_acl = _cp_insert_privileges(database)
    assert len(before_acl) == 31, "ROLLBACK_RED_CP_ALLOWLIST_SIZE_CHANGED"
    assert not any(before_acl.values()), "ROLLBACK_RED_CP_INSERT_DENIALS_NOT_INSTALLED_BEFORE_FORGED_GUC"

    _set_forged_rollback_guc(database)
    try:
        with pytest.raises(Exception) as refusal:
            command.downgrade(_config(database.url), BASE)
        message = str(refusal.value).lower()
        assert any(token in message for token in ("maintenance", "attest", "signature", "quiesc", "manifest", "refus")), (
            "ROLLBACK_RED_FORGED_GUC_WRONG_FAILURE: downgrade failed without an explicit "
            f"maintenance-attestation refusal; actual={message!r}"
        )
    finally:
        _reset_forged_rollback_guc(database)

    assert _head(database) == before_head == TARGET, "ROLLBACK_RED_HEAD_MUTATED_WITH_FORGED_GUC"
    assert _cp_insert_privileges(database) == before_acl, "ROLLBACK_RED_CP_INSERT_ACL_MUTATED_WITH_FORGED_GUC"


def test_forged_environment_attestation_does_not_authorize_empty_downgrade(database: Engine) -> None:
    """A process environment assertion is not deployment-signed rollback authority."""
    _require_target(database)
    before_head = _head(database)
    before_acl = _cp_insert_privileges(database)
    assert len(before_acl) == 31, "ROLLBACK_RED_CP_ALLOWLIST_SIZE_CHANGED"
    assert not any(before_acl.values()), "ROLLBACK_RED_CP_INSERT_DENIALS_NOT_INSTALLED_BEFORE_FORGED_ENV"

    env_name = "METAPLATFORM_0003B_SIGNED_MAINTENANCE_ATTESTATION"
    old_value = os.environ.get(env_name)
    os.environ[env_name] = "forged-signed-maintenance-attestation-v1"
    try:
        with pytest.raises(Exception) as refusal:
            command.downgrade(_config(database.url), BASE)
        message = str(refusal.value).lower()
        assert any(token in message for token in ("maintenance", "attest", "signature", "quiesc", "manifest", "refus")), (
            "ROLLBACK_RED_FORGED_ENV_WRONG_FAILURE: downgrade failed without an explicit "
            f"maintenance-attestation refusal; actual={message!r}"
        )
    finally:
        if old_value is None:
            os.environ.pop(env_name, None)
        else:
            os.environ[env_name] = old_value

    assert _head(database) == before_head == TARGET, "ROLLBACK_RED_HEAD_MUTATED_WITH_FORGED_ENV"
    assert _cp_insert_privileges(database) == before_acl, "ROLLBACK_RED_CP_INSERT_ACL_MUTATED_WITH_FORGED_ENV"


def test_empty_maintenance_downgrade_and_replay_retain_31_cp_denials(database: Engine) -> None:
    """A verified deployment attestation permits only empty down/replay."""
    _require_target(database)
    before_acl = _cp_insert_privileges(database)
    assert len(before_acl) == 31, "ROLLBACK_RED_CP_ALLOWLIST_SIZE_CHANGED"
    assert not any(before_acl.values()), "ROLLBACK_RED_CP_INSERT_DENIALS_NOT_INSTALLED_BEFORE_DOWN"

    suffix = os.environ["METAPLATFORM_0003B_RED_SUFFIX"]
    verifier_role = "rollback_verifier_" + suffix
    with database.begin() as con:
        con.exec_driver_sql(
            f"CREATE ROLE {verifier_role} LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE "
            "NOINHERIT NOREPLICATION NOBYPASSRLS"
        )
        con.exec_driver_sql(
            f"GRANT metaplatform_control_database_executor TO {verifier_role}"
        )
    verifier = sa.create_engine(database.url.set(username=verifier_role), pool_size=1, max_overflow=0)
    private_key = Ed25519PrivateKey.generate()
    issuer = "deployment-rollback-verifier"
    key_id = "rollback-key-2026-09"
    issued_at = datetime.now(UTC) - timedelta(seconds=1)
    expires_at = issued_at + timedelta(minutes=5)
    try:
        with verifier.connect() as con:
            assert con.exec_driver_sql("SELECT session_user").scalar_one() == verifier_role
            con.exec_driver_sql("SET ROLE metaplatform_control_database_executor")
            acl_digest = str(con.exec_driver_sql(
                "SELECT public.runtime_current_maintenance_acl_digest()"
            ).scalar_one())
        payload = {
            "schema_version": "1.0",
            "kind": "MAINTENANCE_ROLLBACK_ATTESTATION",
            "source_revision": TARGET,
            "target_revision": BASE,
            "database_identity": str(database.url.database),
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
            "nonce": "nonce-0003b-" + suffix,
            "issued_at": issued_at.isoformat().replace("+00:00", "Z"),
            "expires_at": expires_at.isoformat().replace("+00:00", "Z"),
        }
        attestation_json = json.dumps(payload, ensure_ascii=False, sort_keys=True, separators=(",", ":"))
        signature = private_key.sign(attestation_json.encode("utf-8"))
        verified = verify_maintenance_rollback_attestation(
            payload,
            signature,
            private_key.public_key(),
            now=issued_at + timedelta(seconds=1),
            database_identity=str(database.url.database),
            source_revision=TARGET,
            target_revision=BASE,
            topology="connected-private",
            environment="disposable",
            issuer_id=issuer,
            signing_key_id=key_id,
        )
        attestation_id = None
        with verifier.begin() as con:
            con.exec_driver_sql("SET ROLE metaplatform_control_database_executor")
            attestation_id = con.execute(
                sa.text(
                    "SELECT public.runtime_record_maintenance_rollback_attestation("
                    "CAST(:payload AS jsonb), :payload_canonical, :payload_digest, :signature_digest, :key_id, :issuer, :verified_at)"
                ),
                {
                    "payload": attestation_json,
                    "payload_canonical": attestation_json,
                    "payload_digest": verified.payload_digest,
                    "signature_digest": verified.signature_digest,
                    "key_id": key_id,
                    "issuer": issuer,
                    "verified_at": issued_at + timedelta(seconds=1),
                },
            ).scalar_one()
        assert attestation_id is not None
        with verifier.connect() as con:
            con.exec_driver_sql("SET ROLE metaplatform_control_database_executor")
            try:
                with pytest.raises(Exception, match="payload digest mismatch"):
                    con.execute(
                        sa.text(
                            "SELECT public.runtime_record_maintenance_rollback_attestation("
                            "CAST(:payload AS jsonb), :payload_canonical, :payload_digest, :signature_digest, :key_id, :issuer, :verified_at)"
                        ),
                        {
                            "payload": attestation_json,
                            "payload_canonical": attestation_json,
                            "payload_digest": "0" * 64,
                            "signature_digest": verified.signature_digest,
                            "key_id": key_id,
                            "issuer": issuer,
                            "verified_at": issued_at + timedelta(seconds=1),
                        },
                    )
            finally:
                con.rollback()
                con.exec_driver_sql("RESET ROLE")
        with verifier.begin() as con:
            con.exec_driver_sql("SET ROLE metaplatform_control_database_executor")
            con.exec_driver_sql("SELECT public.runtime_assert_maintenance_rollback_attestation()")
        with database.connect() as con:
            assert con.execute(
                sa.text(
                    "SELECT payload_digest FROM public.maintenance_rollback_attestations "
                    "WHERE attestation_id=:attestation_id"
                ),
                {"attestation_id": attestation_id},
            ).scalar_one() == verified.payload_digest
    finally:
        verifier.dispose()
        with database.begin() as con:
            con.exec_driver_sql(f"DROP ROLE IF EXISTS {verifier_role}")

    command.downgrade(_config(database.url), BASE)
    assert _head(database) == BASE, "ROLLBACK_RED_EMPTY_DOWN_HEAD_MISMATCH"
    after_down_acl = _cp_insert_privileges(database)
    assert after_down_acl == before_acl, "ROLLBACK_RED_CP_INSERT_DENIAL_RESTORED_ON_DOWN"

    command.upgrade(_config(database.url), TARGET)
    assert _head(database) == TARGET, "ROLLBACK_RED_REPLAY_HEAD_MISMATCH"
    after_replay_acl = _cp_insert_privileges(database)
    assert after_replay_acl == before_acl, "ROLLBACK_RED_CP_INSERT_DENIAL_NOT_RETAINED_ON_REPLAY"
