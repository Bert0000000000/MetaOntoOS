"""Immutable Artifact core facts and canonical content-Digest utilities.

This module is deliberately limited to shared authority facts.  Artifact
representations, templates, application output profiles, persistence, and
authorization belong to their later owning plans.
"""

from __future__ import annotations

import copy
import hashlib
import hmac
import json
import math
from abc import ABC, abstractmethod
from collections.abc import Mapping
from datetime import UTC, datetime
from decimal import Decimal
from typing import (
    Annotated,
    Any,
    ClassVar,
    Generic,
    Literal,
    NoReturn,
    Self,
    TypeAlias,
    TypeVar,
    cast,
)
from uuid import UUID

from pydantic import (
    BaseModel,
    ConfigDict,
    Field,
    PositiveInt,
    StringConstraints,
    field_validator,
    model_validator,
)
from pydantic_core import core_schema

type JsonScalar = str | int | float | Decimal | bool | None
type JsonValue = (
    JsonScalar | list[JsonValue] | tuple[JsonValue, ...] | dict[str, JsonValue]
)
# Preserve inline Pydantic JSON Schema; PEP 695 aliases introduce $defs/$ref.
Digest: TypeAlias = Annotated[str, Field(pattern=r"^[a-f0-9]{64}$")]  # noqa: UP040 -- preserve existing inline schema
NonEmptyString: TypeAlias = Annotated[  # noqa: UP040 -- preserve existing inline schema
    str, StringConstraints(strip_whitespace=True, min_length=1)
]

_MAX_SAFE_INTEGER = 9_007_199_254_740_991


class FrozenJsonDict(dict[str, object]):
    """A recursively frozen JSON object with normal mapping serialization."""

    def __init__(self, values: Mapping[str, object]) -> None:
        dict.__init__(self, values)

    @staticmethod
    def _immutable(*_args: object, **_kwargs: object) -> NoReturn:
        raise TypeError("canonical content is immutable")

    __setitem__ = _immutable
    __delitem__ = _immutable
    __ior__ = _immutable
    clear = _immutable
    pop = _immutable
    popitem = _immutable
    setdefault = _immutable
    update = _immutable

    @classmethod
    def __get_pydantic_core_schema__(
        cls, _source: object, _handler: object
    ) -> core_schema.CoreSchema:
        input_schema = core_schema.dict_schema(
            core_schema.str_schema(), core_schema.any_schema()
        )
        return core_schema.no_info_plain_validator_function(
            lambda value: freeze_json_object(value),
            json_schema_input_schema=input_schema,
            serialization=core_schema.plain_serializer_function_ser_schema(
                lambda value: _thaw_json_value(value),
            ),
        )


def _utc_datetime(value: datetime, *, field_name: str) -> datetime:
    if value.tzinfo is None or value.utcoffset() is None:
        raise ValueError(f"{field_name} must include a timezone")
    return value.astimezone(UTC)


def utc_rfc3339(value: datetime) -> str:
    """Serialize an aware datetime as a normalized UTC RFC 3339 value."""

    return (
        _utc_datetime(value, field_name="datetime").isoformat().replace("+00:00", "Z")
    )


def _validate_unicode(value: str) -> str:
    if any(0xD800 <= ord(character) <= 0xDFFF for character in value):
        raise ValueError("canonical JSON rejects lone Unicode surrogate code points")
    return value


def _freeze_json_value(value: object, *, object_member: bool = False) -> object:
    if isinstance(value, Mapping):
        frozen: dict[str, object] = {}
        for key, item in value.items():
            if not isinstance(key, str):
                raise TypeError("canonical JSON object keys must be strings")
            _validate_unicode(key)
            if item is None:
                continue
            frozen[key] = _freeze_json_value(item, object_member=True)
        return FrozenJsonDict(frozen)
    if isinstance(value, (list, tuple)):
        return tuple(_freeze_json_value(item) for item in value)
    if isinstance(value, datetime):
        return utc_rfc3339(value)
    if isinstance(value, str):
        return _validate_unicode(value)
    if value is None or isinstance(value, (bool, int, float, Decimal)):
        return copy.deepcopy(value)
    if isinstance(value, UUID):
        return str(value)
    qualifier = "object member" if object_member else "value"
    raise TypeError(f"canonical JSON {qualifier} is not JSON-compatible")


def _thaw_json_value(value: object) -> object:
    if isinstance(value, Mapping):
        return {key: _thaw_json_value(item) for key, item in value.items()}
    if isinstance(value, tuple):
        return [_thaw_json_value(item) for item in value]
    return copy.deepcopy(value)


def freeze_json_object(value: object) -> FrozenJsonDict:
    """Pre-normalize and recursively freeze a JSON object."""

    frozen = _freeze_json_value(value)
    if not isinstance(frozen, FrozenJsonDict):
        raise TypeError("canonical content must be a JSON object")
    return frozen


def _encode_number(value: float | Decimal) -> str:
    if isinstance(value, int):
        if abs(value) > _MAX_SAFE_INTEGER:
            raise ValueError(
                "canonical JSON integers must be exactly representable as IEEE-754 doubles"
            )
        return str(value)

    number = float(value)
    if not math.isfinite(number):
        raise ValueError("canonical JSON rejects NaN and Infinity")
    if number == 0:
        return "0"

    representation = repr(number).lower()
    absolute = abs(number)
    if 1e-6 <= absolute < 1e21:
        fixed = format(Decimal(representation), "f")
        if "." in fixed:
            fixed = fixed.rstrip("0").rstrip(".")
        return fixed

    mantissa, separator, exponent = representation.partition("e")
    if not separator:
        return mantissa.rstrip("0").rstrip(".")
    mantissa = mantissa.removesuffix(".0")
    exponent_value = int(exponent)
    exponent_text = f"+{exponent_value}" if exponent_value >= 0 else str(exponent_value)
    return f"{mantissa}e{exponent_text}"


def _utf16_sort_key(value: str) -> bytes:
    return value.encode("utf-16-be")


def _encode_canonical(value: object) -> str:
    if isinstance(value, FrozenJsonDict):
        members = (
            f"{json.dumps(key, ensure_ascii=False)}:{_encode_canonical(value[key])}"
            for key in sorted(value, key=_utf16_sort_key)
        )
        return "{" + ",".join(members) + "}"
    if isinstance(value, tuple):
        return "[" + ",".join(_encode_canonical(item) for item in value) + "]"
    if isinstance(value, str):
        return json.dumps(value, ensure_ascii=False, allow_nan=False)
    if value is None:
        return "null"
    if value is True:
        return "true"
    if value is False:
        return "false"
    if isinstance(value, (int, float, Decimal)):
        return _encode_number(value)
    raise TypeError("unexpected normalized JSON value")


def canonical_json_bytes(value: object) -> bytes:
    """Return RFC 8785-compatible bytes after MetaPlatform pre-normalization.

    Object-valued ``None`` members are omitted, array ``None`` values remain,
    datetimes are normalized to UTC RFC 3339, keys use UTF-16 ordering, and
    numbers use the ECMAScript formatting thresholds required by JCS.
    """

    return _encode_canonical(_freeze_json_value(value)).encode("utf-8")


def canonical_content_digest(
    object_type: str, schema_version: str, payload: object
) -> str:
    """Hash type-domain-separated canonical content bytes with SHA-256."""

    if not object_type.strip() or not schema_version.strip():
        raise ValueError("object_type and schema_version must be non-empty")
    domain = f"metaplatform:{object_type}:{schema_version}\0".encode()
    return hashlib.sha256(domain + canonical_json_bytes(payload)).hexdigest()


class ImmutableContract(BaseModel):
    """Base for immutable boundary facts; non-validating copy is prohibited."""

    model_config = ConfigDict(arbitrary_types_allowed=True, extra="forbid", frozen=True)

    def model_copy(
        self, *, update: Mapping[str, Any] | None = None, deep: bool = False
    ) -> Self:
        del update, deep
        raise TypeError("immutable contracts do not support model_copy")


SchemaVersionT = TypeVar("SchemaVersionT", bound=str)


# Keep the shared invariant TypeVar; PEP 695 creates a new inferred-variance parameter.
class DigestBoundContract(ImmutableContract, ABC, Generic[SchemaVersionT]):  # noqa: UP046 -- preserve runtime generic parameter identity
    schema_version: SchemaVersionT = cast(SchemaVersionT, "1.0")
    digest: Digest

    digest_object_type: ClassVar[str]

    @abstractmethod
    def digest_payload(self) -> dict[str, object]:
        """Return the complete immutable payload covered by ``digest``."""

    @model_validator(mode="after")
    def _validate_content_digest(self) -> Self:
        expected = canonical_content_digest(
            self.digest_object_type, self.schema_version, self.digest_payload()
        )
        if not hmac.compare_digest(self.digest, expected):
            raise ValueError("digest does not match canonical content")
        return self


class ArtifactEnvelope(DigestBoundContract[Literal["1.0"]]):
    """The immutable structured JSON authority for one Artifact fact."""

    digest_object_type = "artifact-envelope"

    kind: Literal["ARTIFACT"] = "ARTIFACT"
    tenant_id: NonEmptyString
    artifact_id: UUID
    artifact_type: NonEmptyString = "generic"
    run_id: UUID
    business_session_id: UUID
    work_item_id: UUID
    employee_version_digest: Digest
    ontology_digest: Digest
    payload: FrozenJsonDict
    evidence_digests: tuple[Digest, ...]
    created_at: datetime

    @field_validator("payload", mode="before")
    @classmethod
    def _freeze_payload(cls, value: object) -> FrozenJsonDict:
        return freeze_json_object(value)

    @field_validator("created_at")
    @classmethod
    def _normalize_created_at(cls, value: datetime) -> datetime:
        return _utc_datetime(value, field_name="created_at")

    def digest_payload(self) -> dict[str, object]:
        return {
            "kind": self.kind,
            "tenant_id": self.tenant_id,
            "artifact_id": str(self.artifact_id),
            "artifact_type": self.artifact_type,
            "run_id": str(self.run_id),
            "business_session_id": str(self.business_session_id),
            "work_item_id": str(self.work_item_id),
            "employee_version_digest": self.employee_version_digest,
            "ontology_digest": self.ontology_digest,
            "payload": self.payload,
            "evidence_digests": list(self.evidence_digests),
            "created_at": self.created_at,
        }

    @classmethod
    def issue(
        cls,
        *,
        tenant_id: str,
        artifact_id: UUID,
        run_id: UUID,
        business_session_id: UUID,
        work_item_id: UUID,
        employee_version_digest: str,
        ontology_digest: str,
        payload: object,
        evidence_digests: tuple[str, ...],
        created_at: datetime,
        artifact_type: str = "generic",
    ) -> ArtifactEnvelope:
        digest_payload = {
            "kind": "ARTIFACT",
            "tenant_id": tenant_id,
            "artifact_id": str(artifact_id),
            "artifact_type": artifact_type,
            "run_id": str(run_id),
            "business_session_id": str(business_session_id),
            "work_item_id": str(work_item_id),
            "employee_version_digest": employee_version_digest,
            "ontology_digest": ontology_digest,
            "payload": freeze_json_object(payload),
            "evidence_digests": list(evidence_digests),
            "created_at": created_at,
        }
        return cls(
            tenant_id=tenant_id,
            artifact_id=artifact_id,
            artifact_type=artifact_type,
            run_id=run_id,
            business_session_id=business_session_id,
            work_item_id=work_item_id,
            employee_version_digest=employee_version_digest,
            ontology_digest=ontology_digest,
            payload=freeze_json_object(payload),
            evidence_digests=evidence_digests,
            created_at=created_at,
            digest=canonical_content_digest(
                cls.digest_object_type, "1.0", digest_payload
            ),
        )


class ReportArtifact(DigestBoundContract[Literal["1.0"]]):
    digest_object_type = "report-artifact"

    kind: Literal["REPORT"] = "REPORT"
    tenant_id: NonEmptyString
    report_id: UUID
    envelope_digest: Digest
    findings: tuple[FrozenJsonDict, ...]
    evidence_digests: tuple[Digest, ...]
    created_at: datetime

    @field_validator("findings", mode="before")
    @classmethod
    def _freeze_findings(cls, value: object) -> tuple[FrozenJsonDict, ...]:
        if not isinstance(value, (list, tuple)):
            raise TypeError("findings must be a sequence of JSON objects")
        return tuple(freeze_json_object(item) for item in value)

    @field_validator("created_at")
    @classmethod
    def _normalize_created_at(cls, value: datetime) -> datetime:
        return _utc_datetime(value, field_name="created_at")

    def digest_payload(self) -> dict[str, object]:
        return {
            "kind": self.kind,
            "tenant_id": self.tenant_id,
            "report_id": str(self.report_id),
            "envelope_digest": self.envelope_digest,
            "findings": list(self.findings),
            "evidence_digests": list(self.evidence_digests),
            "created_at": self.created_at,
        }

    @classmethod
    def issue(
        cls,
        *,
        tenant_id: str,
        report_id: UUID,
        envelope_digest: str,
        findings: tuple[object, ...],
        evidence_digests: tuple[str, ...],
        created_at: datetime,
    ) -> ReportArtifact:
        frozen_findings = tuple(freeze_json_object(item) for item in findings)
        payload = {
            "kind": "REPORT",
            "tenant_id": tenant_id,
            "report_id": str(report_id),
            "envelope_digest": envelope_digest,
            "findings": list(frozen_findings),
            "evidence_digests": list(evidence_digests),
            "created_at": created_at,
        }
        return cls(
            tenant_id=tenant_id,
            report_id=report_id,
            envelope_digest=envelope_digest,
            findings=frozen_findings,
            evidence_digests=evidence_digests,
            created_at=created_at,
            digest=canonical_content_digest(cls.digest_object_type, "1.0", payload),
        )


class ActionPlan(DigestBoundContract[Literal["1.0"]]):
    digest_object_type = "action-plan"

    kind: Literal["ACTION_PLAN"] = "ACTION_PLAN"
    tenant_id: NonEmptyString
    action_plan_id: UUID
    run_id: UUID
    action_version_digest: Digest
    parameters: FrozenJsonDict
    parameter_digest: Digest
    evidence_digest: Digest
    data_snapshot_digest: Digest
    expires_at: datetime
    created_at: datetime

    @field_validator("parameters", mode="before")
    @classmethod
    def _freeze_parameters(cls, value: object) -> FrozenJsonDict:
        return freeze_json_object(value)

    @field_validator("expires_at", "created_at")
    @classmethod
    def _normalize_datetimes(cls, value: datetime, info: object) -> datetime:
        return _utc_datetime(value, field_name=getattr(info, "field_name", "datetime"))

    @model_validator(mode="after")
    def _validate_parameter_digest_and_expiry(self) -> Self:
        expected = canonical_content_digest(
            "action-parameters", self.schema_version, self.parameters
        )
        if not hmac.compare_digest(self.parameter_digest, expected):
            raise ValueError("parameter_digest does not match canonical parameters")
        if self.expires_at <= self.created_at:
            raise ValueError("ActionPlan expires_at must be after created_at")
        return self

    def digest_payload(self) -> dict[str, object]:
        return {
            "kind": self.kind,
            "tenant_id": self.tenant_id,
            "action_plan_id": str(self.action_plan_id),
            "run_id": str(self.run_id),
            "action_version_digest": self.action_version_digest,
            "parameters": self.parameters,
            "parameter_digest": self.parameter_digest,
            "evidence_digest": self.evidence_digest,
            "data_snapshot_digest": self.data_snapshot_digest,
            "expires_at": self.expires_at,
            "created_at": self.created_at,
        }

    @classmethod
    def issue(
        cls,
        *,
        tenant_id: str,
        action_plan_id: UUID,
        run_id: UUID,
        action_version_digest: str,
        parameters: object,
        evidence_digest: str,
        data_snapshot_digest: str,
        expires_at: datetime,
        created_at: datetime,
    ) -> ActionPlan:
        frozen_parameters = freeze_json_object(parameters)
        parameter_digest = canonical_content_digest(
            "action-parameters", "1.0", frozen_parameters
        )
        payload = {
            "kind": "ACTION_PLAN",
            "tenant_id": tenant_id,
            "action_plan_id": str(action_plan_id),
            "run_id": str(run_id),
            "action_version_digest": action_version_digest,
            "parameters": frozen_parameters,
            "parameter_digest": parameter_digest,
            "evidence_digest": evidence_digest,
            "data_snapshot_digest": data_snapshot_digest,
            "expires_at": expires_at,
            "created_at": created_at,
        }
        return cls(
            tenant_id=tenant_id,
            action_plan_id=action_plan_id,
            run_id=run_id,
            action_version_digest=action_version_digest,
            parameters=frozen_parameters,
            parameter_digest=parameter_digest,
            evidence_digest=evidence_digest,
            data_snapshot_digest=data_snapshot_digest,
            expires_at=expires_at,
            created_at=created_at,
            digest=canonical_content_digest(cls.digest_object_type, "1.0", payload),
        )


class ApprovalRecord(DigestBoundContract[Literal["1.0"]]):
    digest_object_type = "approval-record"

    kind: Literal["APPROVAL"] = "APPROVAL"
    tenant_id: NonEmptyString
    approval_id: UUID
    action_plan_digest: Digest
    parameter_digest: Digest
    evidence_digest: Digest
    data_snapshot_digest: Digest
    policy_version_digest: Digest
    approved_by: NonEmptyString
    allowed_uses: PositiveInt
    expires_at: datetime
    created_at: datetime

    @field_validator("expires_at", "created_at")
    @classmethod
    def _normalize_datetimes(cls, value: datetime, info: object) -> datetime:
        return _utc_datetime(value, field_name=getattr(info, "field_name", "datetime"))

    @model_validator(mode="after")
    def _validate_expiry(self) -> Self:
        if self.expires_at <= self.created_at:
            raise ValueError("ApprovalRecord expires_at must be after created_at")
        return self

    def digest_payload(self) -> dict[str, object]:
        return {
            "kind": self.kind,
            "tenant_id": self.tenant_id,
            "approval_id": str(self.approval_id),
            "action_plan_digest": self.action_plan_digest,
            "parameter_digest": self.parameter_digest,
            "evidence_digest": self.evidence_digest,
            "data_snapshot_digest": self.data_snapshot_digest,
            "policy_version_digest": self.policy_version_digest,
            "approved_by": self.approved_by,
            "allowed_uses": self.allowed_uses,
            "expires_at": self.expires_at,
            "created_at": self.created_at,
        }

    @classmethod
    def issue(
        cls,
        *,
        tenant_id: str,
        approval_id: UUID,
        action_plan_digest: str,
        parameter_digest: str,
        evidence_digest: str,
        data_snapshot_digest: str,
        policy_version_digest: str,
        approved_by: str,
        allowed_uses: int,
        expires_at: datetime,
        created_at: datetime,
    ) -> ApprovalRecord:
        payload = {
            "kind": "APPROVAL",
            "tenant_id": tenant_id,
            "approval_id": str(approval_id),
            "action_plan_digest": action_plan_digest,
            "parameter_digest": parameter_digest,
            "evidence_digest": evidence_digest,
            "data_snapshot_digest": data_snapshot_digest,
            "policy_version_digest": policy_version_digest,
            "approved_by": approved_by,
            "allowed_uses": allowed_uses,
            "expires_at": expires_at,
            "created_at": created_at,
        }
        return cls(
            tenant_id=tenant_id,
            approval_id=approval_id,
            action_plan_digest=action_plan_digest,
            parameter_digest=parameter_digest,
            evidence_digest=evidence_digest,
            data_snapshot_digest=data_snapshot_digest,
            policy_version_digest=policy_version_digest,
            approved_by=approved_by,
            allowed_uses=allowed_uses,
            expires_at=expires_at,
            created_at=created_at,
            digest=canonical_content_digest(cls.digest_object_type, "1.0", payload),
        )


class DecisionRecord(DigestBoundContract[Literal["1.0"]]):
    digest_object_type = "decision-record"

    kind: Literal["DECISION"] = "DECISION"
    tenant_id: NonEmptyString
    decision_id: UUID
    artifact_digest: Digest
    decision: NonEmptyString
    decided_by: NonEmptyString
    evidence_digests: tuple[Digest, ...]
    created_at: datetime

    @field_validator("created_at")
    @classmethod
    def _normalize_created_at(cls, value: datetime) -> datetime:
        return _utc_datetime(value, field_name="created_at")

    def digest_payload(self) -> dict[str, object]:
        return {
            "kind": self.kind,
            "tenant_id": self.tenant_id,
            "decision_id": str(self.decision_id),
            "artifact_digest": self.artifact_digest,
            "decision": self.decision,
            "decided_by": self.decided_by,
            "evidence_digests": list(self.evidence_digests),
            "created_at": self.created_at,
        }

    @classmethod
    def issue(
        cls,
        *,
        tenant_id: str,
        decision_id: UUID,
        artifact_digest: str,
        decision: str,
        decided_by: str,
        evidence_digests: tuple[str, ...],
        created_at: datetime,
    ) -> DecisionRecord:
        payload = {
            "kind": "DECISION",
            "tenant_id": tenant_id,
            "decision_id": str(decision_id),
            "artifact_digest": artifact_digest,
            "decision": decision,
            "decided_by": decided_by,
            "evidence_digests": list(evidence_digests),
            "created_at": created_at,
        }
        return cls(
            tenant_id=tenant_id,
            decision_id=decision_id,
            artifact_digest=artifact_digest,
            decision=decision,
            decided_by=decided_by,
            evidence_digests=evidence_digests,
            created_at=created_at,
            digest=canonical_content_digest(cls.digest_object_type, "1.0", payload),
        )


class ExecutionReceipt(DigestBoundContract[Literal["1.0"]]):
    digest_object_type = "execution-receipt"

    kind: Literal["EXECUTION_RECEIPT"] = "EXECUTION_RECEIPT"
    tenant_id: NonEmptyString
    receipt_id: UUID
    action_plan_digest: Digest
    approval_digest: Digest | None = None
    idempotency_key: NonEmptyString
    status: Literal["SUCCEEDED", "FAILED", "INDETERMINATE", "COMPENSATED"]
    effect_reference: NonEmptyString
    occurred_at: datetime

    @field_validator("occurred_at")
    @classmethod
    def _normalize_occurred_at(cls, value: datetime) -> datetime:
        return _utc_datetime(value, field_name="occurred_at")

    def digest_payload(self) -> dict[str, object]:
        return {
            "kind": self.kind,
            "tenant_id": self.tenant_id,
            "receipt_id": str(self.receipt_id),
            "action_plan_digest": self.action_plan_digest,
            "approval_digest": self.approval_digest,
            "idempotency_key": self.idempotency_key,
            "status": self.status,
            "effect_reference": self.effect_reference,
            "occurred_at": self.occurred_at,
        }

    @classmethod
    def issue(
        cls,
        *,
        tenant_id: str,
        receipt_id: UUID,
        action_plan_digest: str,
        idempotency_key: str,
        status: Literal["SUCCEEDED", "FAILED", "INDETERMINATE", "COMPENSATED"],
        effect_reference: str,
        occurred_at: datetime,
        approval_digest: str | None = None,
    ) -> ExecutionReceipt:
        payload = {
            "kind": "EXECUTION_RECEIPT",
            "tenant_id": tenant_id,
            "receipt_id": str(receipt_id),
            "action_plan_digest": action_plan_digest,
            "approval_digest": approval_digest,
            "idempotency_key": idempotency_key,
            "status": status,
            "effect_reference": effect_reference,
            "occurred_at": occurred_at,
        }
        return cls(
            tenant_id=tenant_id,
            receipt_id=receipt_id,
            action_plan_digest=action_plan_digest,
            approval_digest=approval_digest,
            idempotency_key=idempotency_key,
            status=status,
            effect_reference=effect_reference,
            occurred_at=occurred_at,
            digest=canonical_content_digest(cls.digest_object_type, "1.0", payload),
        )


__all__ = [
    "ActionPlan",
    "ApprovalRecord",
    "ArtifactEnvelope",
    "DecisionRecord",
    "Digest",
    "DigestBoundContract",
    "ExecutionReceipt",
    "FrozenJsonDict",
    "ImmutableContract",
    "JsonValue",
    "NonEmptyString",
    "ReportArtifact",
    "canonical_content_digest",
    "canonical_json_bytes",
    "freeze_json_object",
    "utc_rfc3339",
]
