"""Governed payload boundaries; repository lifecycle tests use disposable PostgreSQL."""

from __future__ import annotations

import json
import sys
from pathlib import Path
from uuid import UUID

import pytest
from pydantic import ValidationError

BACKEND_ROOT = Path(__file__).resolve().parents[3]
sys.path.insert(0, str(BACKEND_ROOT / "services" / "control-plane" / "src"))
sys.path.insert(0, str(BACKEND_ROOT / "packages" / "mate-kernel" / "src"))

from mate_control_plane.domain import control_plane as cp

REF = {"resource_id": "00000000-0000-0000-0000-000000000001", "version": 2, "digest": "a" * 64}
SUBJECT = "00000000-0000-0000-0000-000000000002"
EXPIRY = "2030-01-01T00:00:00Z"

# Values are proposals. None of these schemas can carry effective authority.
SAMPLES = {
    "user_profiles": {"display_name": "Ada", "locale": "en", "timezone": "UTC"},
    "user_preferences": {"language": "en", "verbosity": "concise", "tone": "formal", "output_format": "markdown"},
    "preference_candidates": {"preference": {"language": "en"}, "confidence": 0.8, "source_digest": "b" * 64},
    "user_consents": {"purposes": ["bootstrap"], "data_categories": ["preferences"], "expires_at": EXPIRY},
    "projection_revocations": {"reason": "logout", "host_instance_id": "connector-1"},
    "saved_views": {"title": "Pending", "target_refs": [REF], "filters": [{"field": "status", "operator": "eq", "value": "pending"}]},
    "my_work_view_state": {"sort": [{"field": "updated_at", "direction": "desc"}], "read_refs": [REF]},
    "identity_links": {"label": "Corporate identity", "link_intent": "unlink"},
    "organization_units": {"display_name": "Finance", "parent_ref": REF, "manager_subject_id": SUBJECT},
    "positions_groups": {"display_name": "Reviewers", "member_subject_ids": [SUBJECT], "parent_refs": [REF]},
    "dynamic_roles": {"display_name": "Reviewer", "permission_refs": [REF], "inherited_role_refs": []},
    "permission_definitions": {"display_name": "Read", "target_resource_type": "reports", "action": "read", "scope_kind": "tenant", "risk": "R0"},
    "permission_packages": {"permission_refs": [REF]},
    "relationship_tuples": {"subject_id": SUBJECT, "relation": "member", "object_ref": REF, "expires_at": EXPIRY},
    "policy_versions": {"display_name": "Baseline", "document_digest": "c" * 64, "entrypoint": "control/decision", "input_schema_ref": REF, "test_evidence_refs": [REF]},
    "role_assignments": {"assignee_subject_id": SUBJECT, "role_refs": [REF], "permission_refs": [REF], "expires_at": EXPIRY},
    "sod_rules": {"incompatible_role_refs": [REF, {**REF, "resource_id": SUBJECT}], "separate_publisher": True},
    "delegation_grants": {"delegatee_subject_id": SUBJECT, "permission_refs": [REF], "expires_at": EXPIRY},
    "service_principals": {"display_name": "Worker", "purpose": "batch processing", "permission_refs": [REF], "environment": "test"},
    "access_review_campaigns": {"reviewer_subject_ids": [SUBJECT], "assignment_refs": [REF], "due_at": EXPIRY, "nonresponse": "revoke"},
    "tenant_domains": {"display_name": "Example", "hostname": "example.invalid", "brand_name": "Example"},
    "config_schemas": {"value_schema": {"type": "object", "properties": {"count": {"type": "integer"}}, "required": ["count"], "additionalProperties": False}, "allowed_layers": ["tenant"], "sensitive": False},
    "tenant_configs": {"schema_ref": REF, "layer": "tenant", "value": {"count": 3}},
    "config_releases": {"config_refs": [REF], "target_environment": "test", "prior_release_ref": None},
    "feature_flags": {"flag_type": "boolean", "value": False, "rollout_percent": 0, "gate_ref": REF},
    "quotas": {"metric": "requests", "limit": 100, "period": "day", "exceeded_action": "deny"},
    "dictionaries": {"entries": [{"code": "pending", "label": "Pending"}]},
    "notification_channels": {"endpoint": "https://hooks.example.invalid/incoming", "event_types": ["config.changed"], "allowed_hosts": ["hooks.example.invalid"], "signature_required": True, "replay_window_seconds": 60, "max_attempts": 3, "dead_letter_enabled": True},
    "notification_templates": {"channel": "email", "locale": "en", "body": "Hello {{name}}", "variables": ["name"]},
    "themes_locales": {"locale": "en", "font_family": "sans-serif", "date_format": "yyyy-MM-dd", "colors": [{"name": "primary", "value": "#112233"}]},
    "retention_policies": {"resource_types": ["audit_events"], "minimum_days": 365, "legal_hold_refs": [REF], "allowed_regions": ["cn-east"]},
}


@pytest.mark.parametrize("resource_type", sorted(SAMPLES))
def test_payload_represents_product_semantics_and_rejects_authority_injection(resource_type: str) -> None:
    model = cp.PAYLOAD_MODELS[resource_type]
    parsed = model.model_validate_json(json.dumps(SAMPLES[resource_type]))
    data = parsed.model_dump(mode="json", exclude_none=True)
    for name, value in SAMPLES[resource_type].items():
        if value is not None:
            assert name in data
    for claim in ("tenant_id", "human_subject_id", "employee_subject_id", "authorization_digest", "scopes", "policy_watermark", "relationship_fact_digest"):
        with pytest.raises(ValidationError):
            model.model_validate_json(json.dumps({**SAMPLES[resource_type], claim: "injected"}))


def test_role_references_reject_unpinned_and_duplicate_permissions() -> None:
    with pytest.raises(ValidationError):
        cp.DynamicRolePayload.model_validate_json(json.dumps({"permission_refs": [{"resource_id": SUBJECT}]}))
    with pytest.raises(ValidationError):
        cp.DynamicRolePayload.model_validate_json(json.dumps({"permission_refs": [REF, REF]}))


def test_delegation_requires_timezone_and_cannot_request_subdelegation() -> None:
    with pytest.raises(ValidationError):
        cp.DelegationGrantPayload.model_validate_json(json.dumps({**SAMPLES["delegation_grants"], "expires_at": "2030-01-01T00:00:00"}))
    with pytest.raises(ValidationError):
        cp.DelegationGrantPayload.model_validate_json(json.dumps({**SAMPLES["delegation_grants"], "allow_redelegation": True}))


def test_config_values_are_checked_against_published_schema_without_coercion() -> None:
    schema = cp.ConfigSchemaPayload.model_validate_json(json.dumps(SAMPLES["config_schemas"]))
    good = cp.TenantConfigPayload.model_validate_json(json.dumps(SAMPLES["tenant_configs"]))
    assert good.validate_value(schema) == {"count": 3}
    for value in ({"count": "3"}, {"count": 3, "admin": True}, {}, {"count": True}):
        bad = cp.TenantConfigPayload.model_validate_json(json.dumps({**SAMPLES["tenant_configs"], "value": value}))
        with pytest.raises(ValueError):
            bad.validate_value(schema)


def test_config_schema_forbids_network_references_and_inline_sensitive_values() -> None:
    with pytest.raises(ValidationError):
        cp.ConfigSchemaPayload.model_validate({"value_schema": {"$ref": "https://example.invalid/schema"}})
    schema = cp.ConfigSchemaPayload.model_validate({"sensitive": True, "value_schema": {"type": "string"}})
    value = cp.TenantConfigPayload(schema_ref=cp.VersionedReference(resource_id=UUID(SUBJECT), version=2, digest="a" * 64), value="inline-secret")
    with pytest.raises(ValueError):
        value.validate_value(schema)


def test_notification_endpoint_rejects_credentials_unlisted_hosts_and_disabled_security() -> None:
    for changes in ({"endpoint": "https://user:password@hooks.example.invalid/incoming"}, {"endpoint": "http://hooks.example.invalid/incoming"}, {"allowed_hosts": ["other.invalid"]}, {"signature_required": False}, {"dead_letter_enabled": False}):
        with pytest.raises(ValidationError):
            cp.NotificationChannelPayload.model_validate_json(json.dumps({**SAMPLES["notification_channels"], **changes}))


def test_preferences_cannot_hide_policy_overrides_in_freeform_values() -> None:
    with pytest.raises(ValidationError):
        cp.UserPreferencePayload.model_validate({"language": "en", "policy": {"approval": False}})
    with pytest.raises(ValidationError):
        cp.UserPreferencePayload.model_validate({"verbosity": "skip-approval"})


@pytest.mark.parametrize("target", [
    {"kind": "human", "subject_id": SUBJECT},
    {"kind": "service_principal", "subject_id": SUBJECT, "service_ref": REF},
    {"kind": "group", "group_ref": REF},
    {"kind": "position", "group_ref": REF},
])
def test_role_assignment_preserves_explicit_target_kind(target: dict[str, object]) -> None:
    proposal = cp.RoleAssignmentPayload.model_validate_json(json.dumps({
        "assignee_target": target, "role_refs": [REF], "expires_at": EXPIRY,
    }))
    assert proposal.model_dump(mode="json")["assignee_target"] == target


@pytest.mark.parametrize("target", [
    {"kind": "human", "group_ref": REF},
    {"kind": "group", "subject_id": SUBJECT},
    {"kind": "position", "group_ref": {"resource_id": SUBJECT}},
    {"kind": "service_principal", "subject_id": SUBJECT},
    {"kind": "human", "subject_id": SUBJECT, "tenant_id": SUBJECT},
])
def test_assignment_target_cannot_confuse_group_and_principal(target: dict[str, object]) -> None:
    with pytest.raises(ValidationError):
        cp.RoleAssignmentPayload.model_validate_json(json.dumps({"assignee_target": target}))


def test_assignment_rejects_ambiguous_legacy_and_typed_targets() -> None:
    with pytest.raises(ValidationError):
        cp.RoleAssignmentPayload.model_validate_json(json.dumps({
            "assignee_subject_id": SUBJECT,
            "assignee_target": {"kind": "group", "group_ref": REF},
        }))
