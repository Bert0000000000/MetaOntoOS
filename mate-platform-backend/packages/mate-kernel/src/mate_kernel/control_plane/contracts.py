"""Immutable, versioned contracts shared at the control-plane boundary."""

from __future__ import annotations

import copy
import hashlib
import hmac
import json
import re
from collections.abc import Mapping
from datetime import UTC, datetime
from typing import (
    Annotated,
    Any,
    Generic,
    Literal,
    NoReturn,
    Self,
    TypeAlias,
    TypeVar,
)
from uuid import UUID

from pydantic import (
    BaseModel,
    ConfigDict,
    Field,
    PositiveInt,
    field_validator,
    model_validator,
)

type JsonValue = str | int | float | bool | None | list[JsonValue] | dict[str, JsonValue]
# Preserve inline Pydantic JSON Schema; PEP 695 aliases introduce $defs/$ref.
Audience: TypeAlias = Literal["codex", "claude-code", "deepseek-harness", "hermes"]  # noqa: UP040 -- preserve existing inline schema
EventType: TypeAlias = Literal[  # noqa: UP040 -- preserve existing inline schema
    "control.user-context.changed.v1",
    "control.authorization.changed.v1",
    "control.tenant-config.changed.v1",
]
LifecycleAction: TypeAlias = Literal["publish", "retire", "revoke", "archive"]  # noqa: UP040 -- preserve existing inline schema
NonEmptyString = Annotated[str, Field(min_length=1)]

EVENT_TYPES: tuple[EventType, ...] = (
    "control.user-context.changed.v1",
    "control.authorization.changed.v1",
    "control.tenant-config.changed.v1",
)
AGGREGATE_ID_PATTERN = re.compile(r"^[^:\s]+:[^\s].*$")


class FrozenJsonDict(dict[str, object]):
    """A recursively frozen JSON object suitable for a public projection."""

    def __init__(self, values: Mapping[str, object]) -> None:
        dict.__init__(self, values)

    @staticmethod
    def _immutable(*_args: object, **_kwargs: object) -> NoReturn:
        raise TypeError("projection data is immutable")

    __setitem__ = _immutable
    __delitem__ = _immutable
    __ior__ = _immutable
    clear = _immutable
    pop = _immutable
    popitem = _immutable
    setdefault = _immutable
    update = _immutable


def _freeze_json_value(value: object) -> object:
    if isinstance(value, dict):
        if not all(isinstance(key, str) for key in value):
            raise ValueError("JSON object keys must be strings")
        return FrozenJsonDict({key: _freeze_json_value(item) for key, item in value.items()})
    if isinstance(value, list):
        return tuple(_freeze_json_value(item) for item in value)
    if value is None or isinstance(value, (str, int, float, bool)):
        return copy.deepcopy(value)
    raise ValueError("projection preferences must be JSON-compatible")


def _thaw_json_value(value: object) -> JsonValue:
    if isinstance(value, FrozenJsonDict):
        return {key: _thaw_json_value(item) for key, item in value.items()}
    if isinstance(value, tuple):
        return [_thaw_json_value(item) for item in value]
    if value is None or isinstance(value, (str, int, float, bool)):
        return copy.deepcopy(value)
    raise TypeError("frozen projection contained a non-JSON value")


def canonical_digest(value: JsonValue | object) -> str:
    """Return a deterministic SHA-256 digest for JSON-compatible input.

    This compact, sorted JSON encoding is intentionally not presented as a full
    RFC 8785 implementation. Consumers that require RFC 8785 must replace this
    function together with compliance vectors and a locked implementation.
    """

    try:
        payload = json.dumps(
            value,
            allow_nan=False,
            ensure_ascii=False,
            separators=(",", ":"),
            sort_keys=True,
        ).encode("utf-8")
    except (TypeError, ValueError) as error:
        raise ValueError("canonical digest requires JSON-compatible input") from error
    return hashlib.sha256(payload).hexdigest()


class _ImmutableContract(BaseModel):
    model_config = ConfigDict(arbitrary_types_allowed=True, extra="forbid", frozen=True)

    def model_copy(self, *, update: Mapping[str, Any] | None = None, deep: bool = False) -> Self:
        """Block Pydantic's non-validating copy API for immutable contracts."""

        del update, deep
        raise TypeError("immutable contracts do not support model_copy")


class BootstrapSubject(_ImmutableContract):
    """Verified input for bootstrap; callers cannot attach roles or overrides."""

    tenant_id: NonEmptyString
    human_id: NonEmptyString
    host_instance_id: NonEmptyString
    audience: Audience
    policy_watermark: NonEmptyString


class EffectiveContext(_ImmutableContract):
    """Internal authorization result that is minimized before host projection."""

    display_name: NonEmptyString
    preference: dict[str, JsonValue] = Field(default_factory=dict)
    roles: tuple[NonEmptyString, ...] = Field(default_factory=tuple)
    secret_refs: tuple[NonEmptyString, ...] = Field(default_factory=tuple)
    private_fields: dict[str, JsonValue] = Field(default_factory=dict)

    def allowed_preferences(self) -> dict[str, JsonValue]:
        """Return only the host-visible preference subset as an independent copy."""

        return copy.deepcopy(self.preference)


class UserContextProjection(_ImmutableContract):
    """The minimum audience-bound context that may leave the control plane."""

    schema_version: Literal["1.0"] = "1.0"
    tenant_id: NonEmptyString
    human_id: NonEmptyString
    display_name: NonEmptyString
    preferences: FrozenJsonDict = Field(default_factory=lambda: FrozenJsonDict({}))
    audience: Audience
    expires_at: datetime
    digest: NonEmptyString

    @field_validator("expires_at")
    @classmethod
    def _normalize_expiry_to_utc(cls, value: datetime) -> datetime:
        if value.tzinfo is None or value.utcoffset() is None:
            raise ValueError("expires_at must include a timezone")
        return value.astimezone(UTC)

    @field_validator("preferences", mode="before")
    @classmethod
    def _freeze_preferences(cls, value: object) -> FrozenJsonDict:
        frozen = _freeze_json_value(value)
        if not isinstance(frozen, FrozenJsonDict):
            raise ValueError("preferences must be a JSON object")  # noqa: TRY004 -- Pydantic wraps ValueError, not TypeError
        return frozen

    @model_validator(mode="after")
    def _validate_digest(self) -> UserContextProjection:
        if not hmac.compare_digest(self.digest, canonical_digest(self.payload())):
            raise ValueError("projection digest does not match public payload")
        return self

    @classmethod
    def issue(
        cls,
        subject: BootstrapSubject,
        effective: EffectiveContext,
        expires_at: datetime,
    ) -> UserContextProjection:
        if expires_at.tzinfo is None or expires_at.utcoffset() is None:
            raise ValueError("expires_at must include a timezone")
        normalized_expiry = expires_at.astimezone(UTC)
        payload = {
            "tenant_id": subject.tenant_id,
            "human_id": subject.human_id,
            "display_name": effective.display_name,
            "preferences": effective.allowed_preferences(),
            "audience": subject.audience,
            "expires_at": normalized_expiry.isoformat().replace("+00:00", "Z"),
            "schema_version": "1.0",
        }
        return cls(
            tenant_id=subject.tenant_id,
            human_id=subject.human_id,
            display_name=effective.display_name,
            preferences=FrozenJsonDict(effective.allowed_preferences()),
            audience=subject.audience,
            expires_at=normalized_expiry,
            digest=canonical_digest(payload),
        )

    def payload(self) -> dict[str, JsonValue]:
        return {
            "tenant_id": self.tenant_id,
            "human_id": self.human_id,
            "display_name": self.display_name,
            "preferences": _thaw_json_value(self.preferences),
            "audience": self.audience,
            "expires_at": self.expires_at.isoformat().replace("+00:00", "Z"),
            "schema_version": self.schema_version,
        }


class BoundUserContextProjection(_ImmutableContract):
    """Current host context. Legacy 1.0 remains readable only as historical data."""

    schema_version: Literal["1.1"] = "1.1"
    tenant_id: NonEmptyString
    human_id: NonEmptyString
    display_name: NonEmptyString
    preferences: FrozenJsonDict = Field(default_factory=lambda: FrozenJsonDict({}))
    audience: Audience
    host_instance_id: NonEmptyString
    policy_watermark: NonEmptyString
    relationship_watermark: NonEmptyString
    config_watermark: NonEmptyString
    revocation_watermark: NonEmptyString
    expires_at: datetime
    digest: Annotated[str, Field(pattern=r"^[a-f0-9]{64}$")]

    @field_validator("expires_at")
    @classmethod
    def _utc_expiry(cls, value: datetime) -> datetime:
        if value.tzinfo is None or value.utcoffset() is None:
            raise ValueError("expires_at must include a timezone")
        return value.astimezone(UTC)

    @field_validator("preferences", mode="before")
    @classmethod
    def _preferences(cls, value: object) -> FrozenJsonDict:
        frozen = _freeze_json_value(value)
        if not isinstance(frozen, FrozenJsonDict):
            raise ValueError("preferences must be a JSON object")  # noqa: TRY004 -- Pydantic wraps ValueError, not TypeError
        return frozen

    def payload(self) -> dict[str, JsonValue]:
        return {
            "schema_version": self.schema_version,
            "tenant_id": self.tenant_id,
            "human_id": self.human_id,
            "display_name": self.display_name,
            "preferences": _thaw_json_value(self.preferences),
            "audience": self.audience,
            "host_instance_id": self.host_instance_id,
            "policy_watermark": self.policy_watermark,
            "relationship_watermark": self.relationship_watermark,
            "config_watermark": self.config_watermark,
            "revocation_watermark": self.revocation_watermark,
            "expires_at": self.expires_at.isoformat().replace("+00:00", "Z"),
        }

    @model_validator(mode="after")
    def _integrity(self) -> Self:
        if not hmac.compare_digest(self.digest, canonical_digest(self.payload())):
            raise ValueError("projection digest does not match bound public payload")
        return self

    @classmethod
    def issue(
        cls, subject: BootstrapSubject, effective: EffectiveContext, expires_at: datetime,
        *, relationship_watermark: str, config_watermark: str, revocation_watermark: str,
    ) -> Self:
        legacy = UserContextProjection.issue(subject, effective, expires_at)
        payload = {
            **legacy.payload(), "schema_version": "1.1",
            "host_instance_id": subject.host_instance_id,
            "policy_watermark": subject.policy_watermark,
            "relationship_watermark": relationship_watermark,
            "config_watermark": config_watermark,
            "revocation_watermark": revocation_watermark,
        }
        return cls.model_validate({**payload, "digest": canonical_digest(payload)})


class ImpactReportChanged(ValueError):
    """The stored immutable impact report no longer matches a command."""


class ResourceRef(_ImmutableContract):
    """Typed resource identity; UUIDs are never searched across lifecycle tables."""

    resource_type: NonEmptyString
    resource_id: UUID


class LifecycleCommand(_ImmutableContract):
    resource: ResourceRef
    expected_version: PositiveInt
    action: LifecycleAction
    impact_digest: str | None = None
    idempotency_key: NonEmptyString

    def assert_current_impact_digest(self, actual_impact_digest: str) -> None:
        """Reject stale publish confirmation using the stored impact digest."""

        if self.action == "publish" and (
            self.impact_digest is None or not hmac.compare_digest(self.impact_digest, actual_impact_digest)
        ):
            raise ImpactReportChanged("publish confirmation is stale")


DataT = TypeVar("DataT")


# Keep the shared invariant TypeVar; PEP 695 creates a new inferred-variance parameter.
class ControlPlaneEvent(_ImmutableContract, Generic[DataT]):  # noqa: UP046 -- preserve runtime generic parameter identity
    """CloudEvent envelope for the bounded v1 control-plane event catalog."""

    id: UUID
    type: EventType
    specversion: Literal["1.0"]
    tenant_id: NonEmptyString
    subject_id: NonEmptyString
    aggregate_id: NonEmptyString
    aggregate_version: PositiveInt
    correlation_id: UUID
    causation_id: UUID
    data_digest: Annotated[str, Field(pattern=r"^[a-f0-9]{64}$")]
    data: DataT

    @field_validator("data", mode="after")
    @classmethod
    def _freeze_event_data(cls, value: object) -> FrozenJsonDict:
        frozen = _freeze_json_value(value)
        if not isinstance(frozen, FrozenJsonDict):
            raise ValueError("event data must be a JSON object")  # noqa: TRY004 -- Pydantic wraps ValueError, not TypeError
        return frozen

    @model_validator(mode="after")
    def _validate_event_integrity(self) -> ControlPlaneEvent[DataT]:
        expected_prefix = f"{self.tenant_id}:"
        if (
            not self.aggregate_id.startswith(expected_prefix)
            or not AGGREGATE_ID_PATTERN.fullmatch(self.aggregate_id)
        ):
            raise ValueError("aggregate_id is not bound to the event tenant")
        actual_digest = canonical_digest(self.data)
        if not hmac.compare_digest(self.data_digest, actual_digest):
            raise ValueError("data_digest does not match canonical event data")
        return self
