"""Sealed authorization and transaction context for PostgreSQL repositories."""

from __future__ import annotations

import hmac
import json
from collections.abc import Iterator, Mapping
from contextlib import contextmanager
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from typing import Annotated, Any, Literal, Protocol, Self
from uuid import UUID

import sqlalchemy as sa
from mate_kernel.artifact.contracts import canonical_content_digest
from mate_kernel.runtime.contracts import DualSubject
from pydantic import AwareDatetime, BaseModel, ConfigDict, Field, model_validator
from sqlalchemy.exc import DBAPIError

from mate_tech_orchestrator.runtime.artifact_reader import (
    PolicyReadPurpose,
    PolicyReference1,
)


class SQLSession(Protocol):
    def execute(
        self,
        statement: object,
        parameters: Mapping[str, object] | None = None,
    ) -> Any: ...

    def exec_driver_sql(self, statement: str) -> Any: ...


class RuntimeAuthenticationAssertionError(PermissionError):
    """The assertion is malformed, forged, or outside this Runtime audience."""


class RuntimeRepositoryAuthorityError(PermissionError):
    """A repository was called without a server-issued dual-subject authority."""


class RuntimePrincipalRevoked(PermissionError):
    """Either subject or a current authorization watermark is no longer valid."""


class ExecutorOutcomeAssertionError(PermissionError):
    """An executor outcome is forged, malformed, or outside this Runtime."""


type _ActorDigest = Annotated[str, Field(pattern=r"^[a-f0-9]{64}$")]
type _ActorIdentifier = Annotated[UUID, Field(strict=True)]
type _ActorCounter = Annotated[int, Field(ge=0, le=2**53 - 1)]
type _ActorPositiveCounter = Annotated[int, Field(ge=1, le=2**53 - 1)]
type _ActorText = Annotated[str, Field(min_length=1, max_length=1024)]


class PolicyActorAssertion1(BaseModel):
    """Closed, time-bounded policy actor assertion payload.

    This is only the signed-payload shape. It does not verify a signature,
    establish authority, bind transport, read Artifact content, or persist a
    fact. ``PolicyReference1`` and ``PolicyReadPurpose`` are the existing
    Runtime contract types for the exact CP reference and purpose vocabulary.
    """

    model_config = ConfigDict(extra="forbid", frozen=True, strict=True)

    issuer_id: _ActorText
    key_id: _ActorText
    audience: Literal["artifact-owner"]
    service_instance_id: _ActorText
    transport_binding_digest: _ActorDigest
    tenant_id: _ActorIdentifier
    human_subject_id: _ActorIdentifier
    employee_subject_id: _ActorIdentifier
    correlation_id: _ActorIdentifier
    run_id: _ActorIdentifier
    lease_id: _ActorIdentifier
    lease_epoch: _ActorPositiveCounter
    host_id: _ActorIdentifier
    host_session_id: _ActorIdentifier
    assignment_digest: _ActorDigest
    runtime_policy_digest: _ActorDigest
    authorization_digest: _ActorDigest
    source_digest: _ActorDigest
    policy_watermark: _ActorCounter
    relationship_watermark: _ActorCounter
    revocation_watermark: _ActorCounter
    candidate_ref: PolicyReference1
    profile_ref: PolicyReference1
    selector_digest: _ActorDigest
    purpose: PolicyReadPurpose
    issued_at: AwareDatetime
    not_before: AwareDatetime
    authentication_expires_at: AwareDatetime
    expires_at: AwareDatetime
    nonce: _ActorText

    @model_validator(mode="after")
    def validate_deadline(self) -> Self:
        timestamps = (
            self.issued_at,
            self.not_before,
            self.authentication_expires_at,
            self.expires_at,
        )
        if any(
            timestamp.tzinfo is None or timestamp.utcoffset() != timedelta(0)
            for timestamp in timestamps
        ):
            raise ValueError("policy actor assertion timestamps must be UTC")
        if not (
            self.issued_at
            <= self.not_before
            < self.expires_at
            <= self.authentication_expires_at
        ):
            raise ValueError("invalid policy actor assertion deadline order")
        if self.expires_at <= datetime.now(UTC):
            raise ValueError("policy actor assertion must not be expired")
        for identifier in (
            self.tenant_id,
            self.human_subject_id,
            self.employee_subject_id,
            self.correlation_id,
            self.run_id,
            self.lease_id,
            self.host_id,
            self.host_session_id,
            self.candidate_ref.resource_id,
            self.profile_ref.resource_id,
        ):
            if identifier.int == 0:
                raise ValueError("policy actor assertion contains zero identifier")
        return self


@dataclass(frozen=True)
class RuntimeAuthenticationAssertion:
    issuer: str
    audience: str
    tenant_id: UUID
    human_id: UUID
    employee_id: UUID
    correlation_id: UUID
    authorization_digest: str
    policy_watermark: str
    relationship_watermark: str
    revocation_watermark: str
    signature: bytes


@dataclass(frozen=True)
class ExecutorOutcomeAssertion:
    issuer: str
    audience: str
    reservation_id: UUID
    reservation_digest: str
    tenant_id: UUID
    run_id: UUID
    lease_id: UUID
    host_session_id: UUID
    lease_epoch: int
    executor_id: UUID
    status: Literal["SUCCEEDED", "FAILED", "INDETERMINATE", "COMPENSATED"]
    effect_reference: str
    occurred_at: datetime
    outcome_digest: str
    signature: bytes


_VALIDATED_EXECUTOR_OUTCOME_SEAL = object()


@dataclass(frozen=True, init=False, slots=True)
class ValidatedExecutorOutcome:
    issuer: str
    audience: str
    reservation_id: UUID
    reservation_digest: str
    tenant_id: UUID
    run_id: UUID
    lease_id: UUID
    host_session_id: UUID
    lease_epoch: int
    executor_id: UUID
    status: Literal["SUCCEEDED", "FAILED", "INDETERMINATE", "COMPENSATED"]
    effect_reference: str
    occurred_at: datetime
    outcome_digest: str
    _seal: object

    @classmethod
    def _issue(cls, assertion: ExecutorOutcomeAssertion) -> ValidatedExecutorOutcome:
        value = object.__new__(cls)
        for name in (
            "issuer",
            "audience",
            "reservation_id",
            "reservation_digest",
            "tenant_id",
            "run_id",
            "lease_id",
            "host_session_id",
            "lease_epoch",
            "executor_id",
            "status",
            "effect_reference",
            "occurred_at",
            "outcome_digest",
        ):
            object.__setattr__(value, name, getattr(assertion, name))
        object.__setattr__(value, "_seal", _VALIDATED_EXECUTOR_OUTCOME_SEAL)
        return value


def _executor_outcome_payload(assertion: ExecutorOutcomeAssertion) -> dict[str, object]:
    return {
        "audience": assertion.audience,
        "issuer": assertion.issuer,
        "reservation_id": str(assertion.reservation_id),
        "reservation_digest": assertion.reservation_digest,
        "tenant_id": str(assertion.tenant_id),
        "run_id": str(assertion.run_id),
        "lease_id": str(assertion.lease_id),
        "host_session_id": str(assertion.host_session_id),
        "lease_epoch": assertion.lease_epoch,
        "executor_id": str(assertion.executor_id),
        "status": assertion.status,
        "effect_reference": assertion.effect_reference,
        "occurred_at": assertion.occurred_at.astimezone(UTC)
        .isoformat()
        .replace("+00:00", "Z"),
    }


class ExecutorOutcomeAssertionValidator:
    def __init__(
        self,
        *,
        trusted_issuer: str,
        trusted_audience: str,
        verification_key: bytes,
    ) -> None:
        if not trusted_issuer or not trusted_audience:
            raise ValueError("trusted issuer and audience are required")
        if not isinstance(verification_key, bytes) or len(verification_key) < 32:
            raise ValueError("verification_key must contain at least 32 bytes")
        self._trusted_issuer = trusted_issuer
        self._trusted_audience = trusted_audience
        self._verification_key = verification_key

    def validate(self, assertion: object) -> ValidatedExecutorOutcome:
        if not isinstance(assertion, ExecutorOutcomeAssertion):
            raise ExecutorOutcomeAssertionError(
                "a signed executor outcome assertion is required"
            )
        if (
            assertion.issuer != self._trusted_issuer
            or assertion.audience != self._trusted_audience
        ):
            raise ExecutorOutcomeAssertionError(
                "executor outcome issuer or audience is not trusted"
            )
        if assertion.lease_epoch <= 0 or not assertion.effect_reference:
            raise ExecutorOutcomeAssertionError("executor outcome is malformed")
        if (
            assertion.occurred_at.tzinfo is None
            or assertion.occurred_at.utcoffset() is None
        ):
            raise ExecutorOutcomeAssertionError(
                "executor outcome occurred_at must include a timezone"
            )
        payload = _executor_outcome_payload(assertion)
        expected_digest = canonical_content_digest("executor-outcome", "1.0", payload)
        if not hmac.compare_digest(assertion.outcome_digest, expected_digest):
            raise ExecutorOutcomeAssertionError(
                "executor outcome digest does not match signed content"
            )
        signed_payload = {**payload, "outcome_digest": assertion.outcome_digest}
        expected_signature = hmac.digest(
            self._verification_key,
            json.dumps(signed_payload, sort_keys=True, separators=(",", ":")).encode(
                "utf-8"
            ),
            "sha256",
        )
        if not isinstance(assertion.signature, bytes) or not hmac.compare_digest(
            assertion.signature, expected_signature
        ):
            raise ExecutorOutcomeAssertionError("executor outcome signature is invalid")
        return ValidatedExecutorOutcome._issue(assertion)


def require_validated_executor_outcome(outcome: object) -> ValidatedExecutorOutcome:
    if (
        not isinstance(outcome, ValidatedExecutorOutcome)
        or outcome._seal is not _VALIDATED_EXECUTOR_OUTCOME_SEAL
    ):
        raise RuntimeRepositoryAuthorityError(
            "a separately authenticated executor outcome is required"
        )
    return outcome


_VALIDATED_CONTEXT_SEAL = object()


@dataclass(frozen=True, init=False, slots=True)
class ValidatedRuntimeAuthenticationContext:
    issuer: str
    audience: str
    tenant_id: UUID
    human_id: UUID
    employee_id: UUID
    correlation_id: UUID
    authorization_digest: str
    policy_watermark: str
    relationship_watermark: str
    revocation_watermark: str
    _seal: object

    @classmethod
    def _issue(
        cls, assertion: RuntimeAuthenticationAssertion
    ) -> ValidatedRuntimeAuthenticationContext:
        value = object.__new__(cls)
        for name in (
            "issuer",
            "audience",
            "tenant_id",
            "human_id",
            "employee_id",
            "correlation_id",
            "authorization_digest",
            "policy_watermark",
            "relationship_watermark",
            "revocation_watermark",
        ):
            object.__setattr__(value, name, getattr(assertion, name))
        object.__setattr__(value, "_seal", _VALIDATED_CONTEXT_SEAL)
        return value


def _assertion_message(assertion: RuntimeAuthenticationAssertion) -> bytes:
    return json.dumps(
        {
            "audience": assertion.audience,
            "authorization_digest": assertion.authorization_digest,
            "correlation_id": str(assertion.correlation_id),
            "employee_id": str(assertion.employee_id),
            "human_id": str(assertion.human_id),
            "issuer": assertion.issuer,
            "policy_watermark": assertion.policy_watermark,
            "relationship_watermark": assertion.relationship_watermark,
            "revocation_watermark": assertion.revocation_watermark,
            "tenant_id": str(assertion.tenant_id),
        },
        sort_keys=True,
        separators=(",", ":"),
    ).encode("utf-8")


class RuntimeAuthenticationAssertionValidator:
    def __init__(
        self,
        *,
        trusted_issuer: str,
        trusted_audience: str,
        verification_key: bytes,
    ) -> None:
        if not trusted_issuer or not trusted_audience:
            raise ValueError("trusted issuer and audience are required")
        if not isinstance(verification_key, bytes) or len(verification_key) < 32:
            raise ValueError("verification_key must contain at least 32 bytes")
        self._trusted_issuer = trusted_issuer
        self._trusted_audience = trusted_audience
        self._verification_key = verification_key

    def validate(self, assertion: object) -> ValidatedRuntimeAuthenticationContext:
        if not isinstance(assertion, RuntimeAuthenticationAssertion):
            raise RuntimeAuthenticationAssertionError(
                "a signed Runtime authentication assertion is required"
            )
        if assertion.issuer != self._trusted_issuer:
            raise RuntimeAuthenticationAssertionError("assertion issuer is not trusted")
        if assertion.audience != self._trusted_audience:
            raise RuntimeAuthenticationAssertionError(
                "assertion audience is not this Runtime"
            )
        if not all(
            isinstance(value, UUID)
            for value in (
                assertion.tenant_id,
                assertion.human_id,
                assertion.employee_id,
                assertion.correlation_id,
            )
        ):
            raise RuntimeAuthenticationAssertionError(
                "assertion UUID claims are malformed"
            )
        if not isinstance(assertion.signature, bytes):
            raise RuntimeAuthenticationAssertionError("assertion proof is malformed")
        expected = hmac.digest(
            self._verification_key, _assertion_message(assertion), "sha256"
        )
        if not hmac.compare_digest(assertion.signature, expected):
            raise RuntimeAuthenticationAssertionError("assertion proof is invalid")
        return ValidatedRuntimeAuthenticationContext._issue(assertion)


_VERIFIED_PRINCIPAL_SEAL = object()


@dataclass(frozen=True, init=False, slots=True)
class VerifiedRuntimePrincipal:
    tenant_id: UUID
    human_id: UUID
    employee_id: UUID
    correlation_id: UUID
    authorization_digest: str
    policy_watermark: str
    relationship_watermark: str
    revocation_watermark: str
    _seal: object

    @classmethod
    def _issue(
        cls, context: ValidatedRuntimeAuthenticationContext
    ) -> VerifiedRuntimePrincipal:
        value = object.__new__(cls)
        for name in (
            "tenant_id",
            "human_id",
            "employee_id",
            "correlation_id",
            "authorization_digest",
            "policy_watermark",
            "relationship_watermark",
            "revocation_watermark",
        ):
            object.__setattr__(value, name, getattr(context, name))
        object.__setattr__(value, "_seal", _VERIFIED_PRINCIPAL_SEAL)
        return value

    def as_contract(self) -> DualSubject:
        return DualSubject(
            tenant_id=str(self.tenant_id),
            human_id=str(self.human_id),
            employee_id=str(self.employee_id),
            authorization_digest=self.authorization_digest,
            policy_watermark=self.policy_watermark,
            relationship_watermark=self.relationship_watermark,
            revocation_watermark=self.revocation_watermark,
        )


def _one_mapping(result: Any) -> Mapping[str, Any] | None:
    return result.mappings().one_or_none()  # type: ignore[no-any-return]


def _resolve_current_dual_subject(
    session: SQLSession,
    *,
    tenant_id: UUID,
    human_id: UUID,
    employee_id: UUID,
    policy_watermark: str,
    relationship_watermark: str,
    revocation_watermark: str,
) -> Mapping[str, Any]:
    row = _one_mapping(
        session.execute(
            sa.text(
                "SELECT tenant_id, human_id, employee_id, policy_watermark, "
                "relationship_watermark, revocation_watermark "
                "FROM public.verify_runtime_dual_subject("
                ":tenant_id, :human_id, :employee_id, :policy_watermark, "
                ":relationship_watermark, :revocation_watermark)"
            ),
            {
                "tenant_id": tenant_id,
                "human_id": human_id,
                "employee_id": employee_id,
                "policy_watermark": policy_watermark,
                "relationship_watermark": relationship_watermark,
                "revocation_watermark": revocation_watermark,
            },
        )
    )
    if row is None:
        raise RuntimePrincipalRevoked(
            "dual subject or current authorization watermark is no longer valid"
        )
    if (
        UUID(str(row["tenant_id"])) != tenant_id
        or UUID(str(row["human_id"])) != human_id
        or UUID(str(row["employee_id"])) != employee_id
        or str(row["policy_watermark"]) != policy_watermark
        or str(row["relationship_watermark"]) != relationship_watermark
        or str(row["revocation_watermark"]) != revocation_watermark
    ):
        raise RuntimePrincipalRevoked(
            "dual-subject verifier returned a mismatched fact"
        )
    return row


def _install_runtime_database_context(
    session: SQLSession,
    *,
    tenant_id: UUID,
    human_id: UUID,
    correlation_id: UUID,
) -> None:
    session.exec_driver_sql("SET LOCAL ROLE metaplatform_runtime_app")
    for setting, value in (
        ("app.tenant_id", tenant_id),
        ("app.principal_id", human_id),
        ("app.correlation_id", correlation_id),
    ):
        session.execute(
            sa.text("SELECT set_config(:setting, :value, true)"),
            {"setting": setting, "value": str(value)},
        )


def _clear_runtime_database_context(session: SQLSession) -> None:
    for setting in (
        "app.correlation_id",
        "app.principal_id",
        "app.tenant_id",
    ):
        session.execute(
            sa.text("SELECT set_config(:setting, '', true)"),
            {"setting": setting},
        )
    session.exec_driver_sql("RESET ROLE")


class RuntimePrincipalVerifier:
    def __init__(
        self,
        session: SQLSession,
        assertion_validator: RuntimeAuthenticationAssertionValidator,
    ) -> None:
        self._session = session
        if not isinstance(assertion_validator, RuntimeAuthenticationAssertionValidator):
            raise TypeError("assertion_validator must be a Runtime validator")
        self._validator = assertion_validator

    def verify(
        self, assertion: RuntimeAuthenticationAssertion
    ) -> VerifiedRuntimePrincipal:
        context = self._validator.validate(assertion)
        _install_runtime_database_context(
            self._session,
            tenant_id=context.tenant_id,
            human_id=context.human_id,
            correlation_id=context.correlation_id,
        )
        try:
            _resolve_current_dual_subject(
                self._session,
                tenant_id=context.tenant_id,
                human_id=context.human_id,
                employee_id=context.employee_id,
                policy_watermark=context.policy_watermark,
                relationship_watermark=context.relationship_watermark,
                revocation_watermark=context.revocation_watermark,
            )
        except DBAPIError:
            raise
        except BaseException:
            _clear_runtime_database_context(self._session)
            raise
        else:
            _clear_runtime_database_context(self._session)
        return VerifiedRuntimePrincipal._issue(context)


def require_verified_principal(actor: object) -> VerifiedRuntimePrincipal:
    if (
        not isinstance(actor, VerifiedRuntimePrincipal)
        or actor._seal is not _VERIFIED_PRINCIPAL_SEAL
    ):
        raise RuntimeRepositoryAuthorityError(
            "a server-issued, current dual-subject principal is required"
        )
    return actor


class PostgreSQLAuthorityStore:
    """Base for repositories that must execute with current sealed authority."""

    def __init__(self, session: SQLSession) -> None:
        self.session = session

    def revalidate(self, actor: object) -> VerifiedRuntimePrincipal:
        principal = require_verified_principal(actor)
        _resolve_current_dual_subject(
            self.session,
            tenant_id=principal.tenant_id,
            human_id=principal.human_id,
            employee_id=principal.employee_id,
            policy_watermark=principal.policy_watermark,
            relationship_watermark=principal.relationship_watermark,
            revocation_watermark=principal.revocation_watermark,
        )
        return principal

    @contextmanager
    def transaction(self, actor: object) -> Iterator[VerifiedRuntimePrincipal]:
        principal = require_verified_principal(actor)
        _install_runtime_database_context(
            self.session,
            tenant_id=principal.tenant_id,
            human_id=principal.human_id,
            correlation_id=principal.correlation_id,
        )

        try:
            self.revalidate(principal)
            yield principal
        except DBAPIError:
            # PostgreSQL rejects every statement after a database error until
            # the owning transaction rolls back.  SET LOCAL already scopes the
            # role and GUCs to that rollback, so preserve the original failure.
            raise
        except BaseException:
            _clear_runtime_database_context(self.session)
            raise
        else:
            _clear_runtime_database_context(self.session)

    def lock_idempotency(self, *parts: object) -> None:
        key = ":".join(str(part) for part in parts)
        self.session.execute(
            sa.text("SELECT pg_advisory_xact_lock(hashtextextended(:key, 0))"),
            {"key": key},
        )


class RuntimeSQLStore(PostgreSQLAuthorityStore):
    """Named concrete store used by later Runtime repository composition."""


__all__ = [
    "ExecutorOutcomeAssertion",
    "ExecutorOutcomeAssertionError",
    "ExecutorOutcomeAssertionValidator",
    "PostgreSQLAuthorityStore",
    "RuntimeAuthenticationAssertion",
    "RuntimeAuthenticationAssertionError",
    "RuntimeAuthenticationAssertionValidator",
    "RuntimePrincipalRevoked",
    "RuntimePrincipalVerifier",
    "RuntimeRepositoryAuthorityError",
    "RuntimeSQLStore",
    "SQLSession",
    "ValidatedExecutorOutcome",
    "ValidatedRuntimeAuthenticationContext",
    "VerifiedRuntimePrincipal",
    "require_validated_executor_outcome",
    "require_verified_principal",
]
