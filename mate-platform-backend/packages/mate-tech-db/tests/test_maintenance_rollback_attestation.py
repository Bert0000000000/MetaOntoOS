"""Tests for the deployment-owned maintenance rollback attestation verifier."""

from __future__ import annotations

from datetime import UTC, datetime, timedelta

import pytest
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey
from mate_tech_db.maintenance_rollback import (
    MaintenanceRollbackAttestation1,
    MaintenanceRollbackVerificationError,
    MaintenanceRollbackVerifier,
    VerifiedMaintenanceRollbackAttestation1,
    verify_maintenance_rollback_attestation,
)

SOURCE = "0003b_control_approval_owner_v1"
TARGET = "0003a_control_seam_canonical_v1"
SOURCE_0017 = "0017_runtime_work_item_priority_dependency_v1"
TARGET_0017 = "0016_control_plane_outbox_retry_v1"
NOW = datetime(2026, 9, 7, 12, 0, tzinfo=UTC)


def _digest(char: str) -> str:
    return char * 64


def _payload() -> MaintenanceRollbackAttestation1:
    return MaintenanceRollbackAttestation1(
        source_revision=SOURCE,
        target_revision=TARGET,
        database_identity="metaplatform_0003b_red",
        topology="connected-private",
        environment="disposable",
        manifest_digest=_digest("a"),
        migration_receipt_digest=_digest("b"),
        quiescence_digest=_digest("c"),
        storage_inventory_digest=_digest("d"),
        backup_reconciliation_digest=_digest("e"),
        retained_acl_digest=_digest("f"),
        issuer_id="deployment-rollback-verifier",
        signing_key_id="rollback-key-2026-09",
        nonce="nonce-0003b-1",
        issued_at=NOW,
        expires_at=NOW + timedelta(minutes=5),
    )


def test_valid_deployment_signature_returns_opaque_verified_attestation() -> None:
    private_key = Ed25519PrivateKey.generate()
    payload = _payload()
    signature = private_key.sign(payload.canonical_bytes)

    verified = verify_maintenance_rollback_attestation(
        payload,
        signature,
        private_key.public_key(),
        now=NOW + timedelta(seconds=1),
        database_identity=payload.database_identity,
        source_revision=SOURCE,
        target_revision=TARGET,
        topology=payload.topology,
        environment=payload.environment,
        issuer_id=payload.issuer_id,
        signing_key_id=payload.signing_key_id,
    )

    assert isinstance(verified, VerifiedMaintenanceRollbackAttestation1)
    assert verified.payload_digest == payload.payload_digest
    assert verified.signature_digest == __import__("hashlib").sha256(signature).hexdigest()


def test_configured_verifier_pins_issuer_key_and_revisions() -> None:
    private_key = Ed25519PrivateKey.generate()
    payload = _payload()
    signature = private_key.sign(payload.canonical_bytes)
    verifier = MaintenanceRollbackVerifier(
        public_key=private_key.public_key(),
        issuer_id=payload.issuer_id,
        signing_key_id=payload.signing_key_id,
    )

    verified = verifier.verify(
        payload,
        signature,
        now=NOW + timedelta(seconds=1),
        database_identity=payload.database_identity,
        topology=payload.topology,
        environment=payload.environment,
    )

    assert verified.payload.source_revision == SOURCE
    assert verified.payload.target_revision == TARGET


def test_forged_signature_or_context_is_rejected() -> None:
    private_key = Ed25519PrivateKey.generate()
    wrong_key = Ed25519PrivateKey.generate()
    payload = _payload()
    signature = private_key.sign(payload.canonical_bytes)

    with pytest.raises(MaintenanceRollbackVerificationError, match="signature"):
        verify_maintenance_rollback_attestation(
            payload,
            wrong_key.sign(payload.canonical_bytes),
            private_key.public_key(),
            now=NOW,
            database_identity=payload.database_identity,
            source_revision=SOURCE,
            target_revision=TARGET,
            topology=payload.topology,
            environment=payload.environment,
            issuer_id=payload.issuer_id,
            signing_key_id=payload.signing_key_id,
        )

    with pytest.raises(MaintenanceRollbackVerificationError, match="database identity"):
        verify_maintenance_rollback_attestation(
            payload,
            signature,
            private_key.public_key(),
            now=NOW,
            database_identity="another-database",
            source_revision=SOURCE,
            target_revision=TARGET,
            topology=payload.topology,
            environment=payload.environment,
            issuer_id=payload.issuer_id,
            signing_key_id=payload.signing_key_id,
        )


def test_expired_attestation_and_wrong_revision_are_rejected() -> None:
    private_key = Ed25519PrivateKey.generate()
    payload = _payload()
    signature = private_key.sign(payload.canonical_bytes)

    with pytest.raises(MaintenanceRollbackVerificationError, match="expired"):
        verify_maintenance_rollback_attestation(
            payload,
            signature,
            private_key.public_key(),
            now=NOW + timedelta(minutes=6),
            database_identity=payload.database_identity,
            source_revision=SOURCE,
            target_revision=TARGET,
            topology=payload.topology,
            environment=payload.environment,
            issuer_id=payload.issuer_id,
            signing_key_id=payload.signing_key_id,
        )

    with pytest.raises(MaintenanceRollbackVerificationError, match="source revision"):
        verify_maintenance_rollback_attestation(
            payload,
            signature,
            private_key.public_key(),
            now=NOW,
            database_identity=payload.database_identity,
            source_revision="0003a_control_seam_canonical_v1",
            target_revision=TARGET,
            topology=payload.topology,
            environment=payload.environment,
            issuer_id=payload.issuer_id,
            signing_key_id=payload.signing_key_id,
        )


def test_verified_result_cannot_be_fabricated() -> None:
    with pytest.raises(TypeError):
        VerifiedMaintenanceRollbackAttestation1()


def test_0017_revision_pair_is_valid_but_cross_revision_pairs_are_rejected() -> None:
    private_key = Ed25519PrivateKey.generate()
    payload = _payload().model_dump()
    payload["source_revision"] = SOURCE_0017
    payload["target_revision"] = TARGET_0017
    encoded = MaintenanceRollbackAttestation1.model_validate(payload)
    signature = private_key.sign(encoded.canonical_bytes)

    verified = verify_maintenance_rollback_attestation(
        encoded,
        signature,
        private_key.public_key(),
        now=NOW + timedelta(seconds=1),
        database_identity=encoded.database_identity,
        source_revision=SOURCE_0017,
        target_revision=TARGET_0017,
        topology=encoded.topology,
        environment=encoded.environment,
        issuer_id=encoded.issuer_id,
        signing_key_id=encoded.signing_key_id,
    )

    assert verified.payload.source_revision == SOURCE_0017
    with pytest.raises(ValueError, match="revision pair"):
        MaintenanceRollbackAttestation1.model_validate(
            {**payload, "target_revision": TARGET}
        )


def test_configured_verifier_can_pin_the_closed_0017_revision_pair() -> None:
    private_key = Ed25519PrivateKey.generate()
    payload_data = _payload().model_dump()
    payload_data["source_revision"] = SOURCE_0017
    payload_data["target_revision"] = TARGET_0017
    payload = MaintenanceRollbackAttestation1.model_validate(payload_data)
    verifier = MaintenanceRollbackVerifier(
        public_key=private_key.public_key(),
        issuer_id=payload.issuer_id,
        signing_key_id=payload.signing_key_id,
        source_revision=SOURCE_0017,
        target_revision=TARGET_0017,
    )

    verified = verifier.verify(
        payload,
        private_key.sign(payload.canonical_bytes),
        now=NOW + timedelta(seconds=1),
        database_identity=payload.database_identity,
        topology=payload.topology,
        environment=payload.environment,
    )

    assert verified.payload.source_revision == SOURCE_0017
    with pytest.raises(ValueError, match="revision pair"):
        MaintenanceRollbackVerifier(
            public_key=private_key.public_key(),
            issuer_id=payload.issuer_id,
            signing_key_id=payload.signing_key_id,
            source_revision=SOURCE_0017,
            target_revision=TARGET,
        )
