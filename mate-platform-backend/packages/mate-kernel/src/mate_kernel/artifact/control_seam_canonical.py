"""Explicit Control seam JSON profile; never a policy or provenance issuer.

Legacy artifact canonicalization is deliberately not used or changed here.
See ADR 2026-09-06, Canonical compatibility decision.
"""

from __future__ import annotations

import hashlib
import hmac
import json
import re
from collections.abc import Mapping
from datetime import datetime
from uuid import UUID

from mate_kernel.artifact.contracts import utc_rfc3339

PROFILE = "control-seam-json-1"
MAX_INTEGER = 9_007_199_254_740_991
BINDING_SHAPE = {
    "schema_version": "text",
    "digest": "digest",
    "kind": "text",
    "tenant_id": "uuid",
    "initiating_human_id": "uuid",
    "employee_subject_id": "uuid",
    "consumer_login": "text",
    "operation": "text",
    "resource_type": "text",
    "resource_id": "uuid",
    "predecessor_id": "uuid?",
    "predecessor_version": "integer?",
    "predecessor_digest": "digest?",
    "candidate_payload_digest": "digest",
    "natural_values_digest": "digest",
    "command_digest": "digest",
    "impact_digest": "digest?",
    "run_id": "uuid",
    "lease_id": "uuid",
    "lease_epoch": "integer",
    "host_session_id": "uuid",
    "assignment_digest": "digest",
    "runtime_policy_digest": "digest",
    "action_version_digest": "digest",
    "source_digest": "digest",
    "policy_publication_id": "uuid",
    "policy_publication_digest": "digest",
    "policy_watermark": "integer",
    "relationship_watermark": "integer",
    "revocation_watermark": "integer",
    "created_at": "timestamp",
    "expires_at": "timestamp",
}
RESOURCE_TYPES = frozenset(
    (
        "user_profiles",
        "user_preferences",
        "preference_candidates",
        "user_consents",
        "projection_revocations",
        "saved_views",
        "my_work_view_state",
        "identity_links",
        "organization_units",
        "positions_groups",
        "dynamic_roles",
        "permission_definitions",
        "permission_packages",
        "relationship_tuples",
        "policy_versions",
        "role_assignments",
        "sod_rules",
        "delegation_grants",
        "service_principals",
        "access_review_campaigns",
        "tenant_domains",
        "config_schemas",
        "tenant_configs",
        "config_releases",
        "feature_flags",
        "quotas",
        "dictionaries",
        "notification_channels",
        "notification_templates",
        "themes_locales",
        "retention_policies",
    )
)


def _json_value(value: object) -> object:
    if isinstance(value, Mapping):
        result: dict[str, object] = {}
        for key, item in value.items():
            if (
                not isinstance(key, str)
                or re.fullmatch(r"[A-Za-z_][A-Za-z_0-9]*", key) is None
            ):
                raise ValueError("seam profile requires ASCII identifier object keys")
            result[key] = _json_value(item)
        return result
    if isinstance(value, (list, tuple)):
        return [_json_value(item) for item in value]
    if value is None or isinstance(value, bool):
        return value
    if isinstance(value, int) and 0 <= value <= MAX_INTEGER:
        return value
    if isinstance(value, str) and not any(
        ord(c) == 0 or 0xD800 <= ord(c) <= 0xDFFF for c in value
    ):
        return value
    raise ValueError("value is outside control-seam-json-1")


def canonical_json(value: object) -> str:
    """Preserve nulls in the restricted PostgreSQL-compatible JSON subset."""
    return json.dumps(
        _json_value(value), ensure_ascii=False, separators=(",", ":"), sort_keys=True
    )


def content_digest(object_type: str, schema_version: str, payload: object) -> str:
    """Use an explicit profile domain, distinct from every legacy Digest."""
    if (
        re.fullmatch(r"[a-z][a-z0-9-]*", object_type) is None
        or re.fullmatch(r"[0-9]+\.[0-9]+", schema_version) is None
    ):
        raise ValueError("invalid seam digest domain")
    domain = f"metaplatform:{PROFILE}:{object_type}:{schema_version}\0"
    return hashlib.sha256(
        (domain + canonical_json(payload)).encode("utf-8")
    ).hexdigest()


def _require_shape(value: object, shape: Mapping[str, str]) -> dict[str, object]:
    if not isinstance(value, Mapping) or set(value) != set(shape):
        raise ValueError("missing or unknown required wire field")
    # Includes null members, which must be validated before any Digest comparison.
    canonical_json(value)
    result = dict(value)
    for key, kind in shape.items():
        item = result[key]
        if item is None and kind.endswith("?"):
            continue
        kind = kind.removesuffix("?")
        if kind == "integer":
            valid = type(item) is int and 0 <= item <= MAX_INTEGER
        elif not isinstance(item, str) or not item:
            valid = False
        elif kind == "uuid":
            try:
                valid = str(UUID(item)) == item
            except ValueError:
                valid = False
        elif kind == "digest":
            valid = re.fullmatch(r"[a-f0-9]{64}", item) is not None
        elif kind == "timestamp":
            try:
                valid = utc_rfc3339(datetime.fromisoformat(item)) == item
            except ValueError:
                valid = False
        else:
            valid = kind == "text"
        if not valid:
            raise ValueError(f"invalid required wire field: {key}")
    return result


def validate_binding(value: object) -> dict[str, object]:
    """Validate complete content shape, not authorization or owner provenance."""
    binding = _require_shape(value, BINDING_SHAPE)
    if binding["schema_version"] != "1.0" or binding["kind"] != "CONTROL_OPERATION":
        raise ValueError("wrong binding contract")
    if binding["operation"] not in (
        "create_draft",
        "revise",
        "publish",
        "retire",
        "revoke",
        "archive",
    ):
        raise ValueError("wrong binding operation")
    if binding["resource_type"] not in RESOURCE_TYPES:
        raise ValueError("unknown Control resource")
    predecessor = [
        binding[key]
        for key in ("predecessor_id", "predecessor_version", "predecessor_digest")
    ]
    if binding["operation"] == "create_draft":
        if any(item is not None for item in predecessor):
            raise ValueError("create_draft must have null predecessor")
    elif (
        any(item is None for item in predecessor) or binding["predecessor_version"] == 0
    ):
        raise ValueError("existing operation requires predecessor")
    if datetime.fromisoformat(str(binding["expires_at"])) <= datetime.fromisoformat(
        str(binding["created_at"])
    ):
        raise ValueError("binding must expire after creation")
    body = {
        key: item
        for key, item in binding.items()
        if key not in ("schema_version", "digest")
    }
    if not hmac.compare_digest(
        str(binding["digest"]), content_digest("control-operation-binding", "1.0", body)
    ):
        raise ValueError("binding digest mismatch")
    return binding


def binding_parameters(binding: object) -> dict[str, object]:
    """Lossless string transport through unchanged ActionPlan1.0 FrozenJsonDict."""
    return {
        "operation": "control-plane-governed",
        "canonical_profile": PROFILE,
        "binding_json": canonical_json(validate_binding(binding)),
    }


def binding_from_parameters(parameters: object) -> dict[str, object]:
    wire = _require_shape(
        parameters,
        {"operation": "text", "canonical_profile": "text", "binding_json": "text"},
    )
    if (
        wire["operation"] != "control-plane-governed"
        or wire["canonical_profile"] != PROFILE
    ):
        raise ValueError("wrong binding transport profile")
    encoded = str(wire["binding_json"])
    try:
        binding = validate_binding(json.loads(encoded))
    except (ValueError, TypeError, RecursionError) as exc:
        raise ValueError("invalid binding JSON") from exc
    # Also rejects duplicate keys, whitespace variants, nonfinite numbers and escapes.
    if canonical_json(binding) != encoded:
        raise ValueError("binding transport must contain canonical JSON")
    return binding
