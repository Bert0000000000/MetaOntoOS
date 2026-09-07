"""Deployment-owned signed maintenance rollback attestation contracts.

The database migration stores only the verified attestation projection.  This
module is the deployment verifier boundary: it verifies the detached Ed25519
signature and binds the signed payload to the database/head/deployment context
before a caller may submit the projection to the restricted SQL owner.
"""

from __future__ import annotations

import hashlib
import json
from collections.abc import Mapping
from dataclasses import dataclass
from datetime import datetime
from typing import Annotated, Literal

from cryptography.exceptions import InvalidSignature
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PublicKey
from pydantic import BaseModel, ConfigDict, Field, model_validator

type Digest = Annotated[str, Field(pattern=r"^[a-f0-9]{64}$")]
type Text = Annotated[str, Field(min_length=1, max_length=256)]
type RollbackSourceRevision = Literal[
    "0003b_control_approval_owner_v1",
    "0017_runtime_work_item_priority_dependency_v1",
]
type RollbackTargetRevision = Literal[
    "0003a_control_seam_canonical_v1",
    "0016_control_plane_outbox_retry_v1",
]

_ROLLBACK_REVISION_PAIRS = frozenset(
    {
        (
            "0003b_control_approval_owner_v1",
            "0003a_control_seam_canonical_v1",
        ),
        (
            "0017_runtime_work_item_priority_dependency_v1",
            "0016_control_plane_outbox_retry_v1",
        ),
    }
)


class MaintenanceRollbackVerificationError(ValueError):
    """The signed attestation is not valid for the requested deployment."""


class _Closed(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True, strict=True)


class MaintenanceRollbackAttestation1(_Closed):
    schema_version: Literal["1.0"] = "1.0"
    kind: Literal["MAINTENANCE_ROLLBACK_ATTESTATION"] = "MAINTENANCE_ROLLBACK_ATTESTATION"
    source_revision: RollbackSourceRevision
    target_revision: RollbackTargetRevision
    database_identity: Text
    topology: Text
    environment: Text
    manifest_digest: Digest
    migration_receipt_digest: Digest
    quiescence_digest: Digest
    storage_inventory_digest: Digest
    backup_reconciliation_digest: Digest
    retained_acl_digest: Digest
    issuer_id: Text
    signing_key_id: Text
    nonce: Text
    issued_at: datetime
    expires_at: datetime

    @model_validator(mode="after")
    def _valid_deadline(self) -> MaintenanceRollbackAttestation1:
        if (self.source_revision, self.target_revision) not in _ROLLBACK_REVISION_PAIRS:
            raise ValueError("maintenance rollback revision pair is invalid")
        if any(
            value.tzinfo is None or value.utcoffset() is None
            for value in (self.issued_at, self.expires_at)
        ):
            raise ValueError("attestation timestamps must be timezone aware")
        if self.expires_at <= self.issued_at:
            raise ValueError("attestation expiry must follow issue time")
        return self

    @property
    def canonical_bytes(self) -> bytes:
        return json.dumps(
            self.model_dump(mode="json"),
            ensure_ascii=False,
            sort_keys=True,
            separators=(",", ":"),
        ).encode("utf-8")

    @property
    def payload_digest(self) -> str:
        return hashlib.sha256(self.canonical_bytes).hexdigest()


@dataclass(frozen=True, slots=True, init=False)
class VerifiedMaintenanceRollbackAttestation1:
    """Opaque result that can only be created by the trusted verifier."""

    payload: MaintenanceRollbackAttestation1
    payload_digest: str
    signature_digest: str
    issuer_id: str
    signing_key_id: str

    def __init__(self) -> None:
        raise TypeError("verified attestation requires deployment signature verification")


@dataclass(frozen=True, slots=True)
class MaintenanceRollbackVerifier:
    """Deployment-configured verifier with a fixed issuer and Ed25519 key."""

    public_key: Ed25519PublicKey
    issuer_id: str
    signing_key_id: str
    source_revision: RollbackSourceRevision = "0003b_control_approval_owner_v1"
    target_revision: RollbackTargetRevision = "0003a_control_seam_canonical_v1"

    def __post_init__(self) -> None:
        if (self.source_revision, self.target_revision) not in _ROLLBACK_REVISION_PAIRS:
            raise ValueError("maintenance rollback revision pair is invalid")

    def verify(
        self,
        payload: MaintenanceRollbackAttestation1 | Mapping[str, object],
        signature: bytes,
        *,
        now: datetime,
        database_identity: str,
        topology: str,
        environment: str,
    ) -> VerifiedMaintenanceRollbackAttestation1:
        return verify_maintenance_rollback_attestation(
            payload,
            signature,
            self.public_key,
            now=now,
            database_identity=database_identity,
            source_revision=self.source_revision,
            target_revision=self.target_revision,
            topology=topology,
            environment=environment,
            issuer_id=self.issuer_id,
            signing_key_id=self.signing_key_id,
        )


def _require_equal(label: str, actual: str, expected: str) -> None:
    if actual != expected:
        raise MaintenanceRollbackVerificationError(f"{label} mismatch")


def verify_maintenance_rollback_attestation(
    payload: MaintenanceRollbackAttestation1 | Mapping[str, object],
    signature: bytes,
    public_key: Ed25519PublicKey,
    *,
    now: datetime,
    database_identity: str,
    source_revision: str,
    target_revision: str,
    topology: str,
    environment: str,
    issuer_id: str,
    signing_key_id: str,
) -> VerifiedMaintenanceRollbackAttestation1:
    """Verify the detached deployment signature and every release binding."""

    try:
        attestation = (
            payload
            if isinstance(payload, MaintenanceRollbackAttestation1)
            else MaintenanceRollbackAttestation1.model_validate_json(
                json.dumps(payload, ensure_ascii=False, separators=(",", ":"))
            )
        )
    except Exception as exc:
        raise MaintenanceRollbackVerificationError("attestation payload invalid") from exc

    if now.tzinfo is None or now.utcoffset() is None:
        raise MaintenanceRollbackVerificationError("verification clock must be timezone aware")
    if now < attestation.issued_at or now >= attestation.expires_at:
        raise MaintenanceRollbackVerificationError("attestation expired or not yet valid")
    _require_equal("database identity", attestation.database_identity, database_identity)
    _require_equal("source revision", attestation.source_revision, source_revision)
    _require_equal("target revision", attestation.target_revision, target_revision)
    _require_equal("topology", attestation.topology, topology)
    _require_equal("environment", attestation.environment, environment)
    _require_equal("issuer", attestation.issuer_id, issuer_id)
    _require_equal("signing key", attestation.signing_key_id, signing_key_id)
    try:
        public_key.verify(signature, attestation.canonical_bytes)
    except (InvalidSignature, ValueError, TypeError) as exc:
        raise MaintenanceRollbackVerificationError("signature invalid") from exc

    result = object.__new__(VerifiedMaintenanceRollbackAttestation1)
    object.__setattr__(result, "payload", attestation)
    object.__setattr__(result, "payload_digest", attestation.payload_digest)
    object.__setattr__(result, "signature_digest", hashlib.sha256(signature).hexdigest())
    object.__setattr__(result, "issuer_id", attestation.issuer_id)
    object.__setattr__(result, "signing_key_id", attestation.signing_key_id)
    return result
