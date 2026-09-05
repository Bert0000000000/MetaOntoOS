"""Repository boundary tests for tenant-scoped control-plane persistence."""

from __future__ import annotations

import hashlib
import hmac
import json
import sys
from collections.abc import Mapping
from dataclasses import replace
from pathlib import Path
from uuid import UUID, uuid4

import pytest

BACKEND_ROOT = Path(__file__).resolve().parents[3]
sys.path.insert(0, str(BACKEND_ROOT / "services" / "control-plane" / "src"))
sys.path.insert(0, str(BACKEND_ROOT / "packages" / "mate-kernel" / "src"))

from mate_control_plane.domain import control_plane as cp
from mate_kernel.control_plane import contracts as kernel_contracts

EXPECTED_NATURAL_COLUMNS: dict[str, tuple[str, ...]] = {
    "user_profiles": ("subject_id", "profile_key"),
    "user_preferences": ("subject_id", "preference_key"),
    "preference_candidates": ("subject_id", "candidate_key"),
    "user_consents": ("subject_id", "consent_scope", "purpose", "term"),
    "projection_revocations": ("audience", "session_key", "revocation_scope"),
    "saved_views": ("owner_subject_id", "view_key"),
    "my_work_view_state": ("subject_id", "view_key"),
    "identity_links": ("subject_id", "identity_provider", "external_subject"),
    "organization_units": ("org_unit_code",),
    "positions_groups": ("resource_kind", "position_group_key"),
    "dynamic_roles": ("role_code",),
    "permission_definitions": ("permission_code",),
    "permission_packages": ("package_key",),
    "relationship_tuples": ("tuple_key",),
    "policy_versions": ("resource_kind", "policy_key"),
    "role_assignments": ("assignment_key",),
    "sod_rules": ("rule_key",),
    "delegation_grants": ("grant_key",),
    "service_principals": ("client_key",),
    "access_review_campaigns": ("campaign_key",),
    "tenant_domains": ("resource_kind", "domain_name"),
    "config_schemas": ("schema_key",),
    "tenant_configs": ("config_key",),
    "config_releases": ("release_key",),
    "feature_flags": ("flag_key",),
    "quotas": ("resource_kind", "quota_key"),
    "dictionaries": ("resource_kind", "dictionary_key"),
    "notification_channels": ("resource_kind", "channel_key"),
    "notification_templates": ("template_key",),
    "themes_locales": ("resource_kind", "theme_locale_key"),
    "retention_policies": ("policy_key",),
}

RESOURCE_KINDS = {
    "positions_groups": "Position",
    "policy_versions": "PolicyDefinition",
    "tenant_domains": "TenantDomain",
    "quotas": "Quota",
    "dictionaries": "Dictionary",
    "notification_channels": "NotificationChannel",
    "themes_locales": "Theme",
}

AUTH_ISSUER = "https://auth.metaplatform.test"
AUTH_AUDIENCE = "metaplatform-control-plane"
AUTH_VERIFICATION_KEY = b"task-2-test-verification-key-32b"


def _assertion_signature(
    *,
    issuer: str,
    audience: str,
    tenant_id: UUID,
    principal_id: UUID,
    correlation_id: UUID,
) -> bytes:
    message = json.dumps(
        {
            "audience": audience,
            "correlation_id": str(correlation_id),
            "issuer": issuer,
            "principal_id": str(principal_id),
            "tenant_id": str(tenant_id),
        },
        sort_keys=True,
        separators=(",", ":"),
    ).encode("utf-8")
    return hmac.digest(AUTH_VERIFICATION_KEY, message, "sha256")


def _authentication_assertion(
    *,
    tenant_id: UUID,
    principal_id: UUID,
    correlation_id: UUID | None = None,
    issuer: str = AUTH_ISSUER,
    audience: str = AUTH_AUDIENCE,
) -> object:
    correlation_id = correlation_id or uuid4()
    return cp.AuthenticationAssertion(
        issuer=issuer,
        audience=audience,
        tenant_id=tenant_id,
        principal_id=principal_id,
        correlation_id=correlation_id,
        signature=_assertion_signature(
            issuer=issuer,
            audience=audience,
            tenant_id=tenant_id,
            principal_id=principal_id,
            correlation_id=correlation_id,
        ),
    )


def _principal_verifier(session: object) -> object:
    return cp.PrincipalVerifier(
        session,
        cp.AuthenticationAssertionValidator(
            trusted_issuer=AUTH_ISSUER,
            trusted_audience=AUTH_AUDIENCE,
            verification_key=AUTH_VERIFICATION_KEY,
        ),
    )


class _Result:
    def __init__(self, row: Mapping[str, object] | None) -> None:
        self._row = row

    def mappings(self) -> _Result:
        return self

    def one_or_none(self) -> Mapping[str, object] | None:
        return self._row

    def all(self) -> list[Mapping[str, object]]:
        return [] if self._row is None else [self._row]


class RecordingSession:
    """Database-boundary double that preserves statement and result ordering."""

    def __init__(
        self,
        rows: list[Mapping[str, object] | None],
        *,
        verification_allowed: bool = True,
    ) -> None:
        self._rows = iter(rows)
        self._verification_allowed = verification_allowed
        self.statements: list[str] = []
        self.parameters: list[dict[str, object]] = []

    def execute(self, statement: object, parameters: Mapping[str, object] | None = None) -> _Result:
        rendered = str(statement)
        self.statements.append(rendered)
        self.parameters.append(dict(parameters or {}))
        if "verify_control_plane_principal" in rendered:
            if not self._verification_allowed:
                return _Result(None)
            return _Result(
                {
                    "tenant_id": self.parameters[-1]["tenant_id"],
                    "principal_id": self.parameters[-1]["principal_id"],
                    "subject_type": "human",
                }
            )
        if rendered.startswith("SET LOCAL") or "pg_advisory_xact_lock" in rendered:
            return _Result(None)
        if "current_setting('transaction_isolation')" in rendered:
            return _Result({"isolation": "read committed"})
        if rendered.startswith(("SELECT id FROM", "SELECT '")):
            return _Result(None)  # no existing natural owner or dependencies in these boundary cases
        row = next(self._rows)
        if row is not None and rendered.startswith("INSERT INTO"):
            # Mirror columns persisted by the real INSERT/trigger for subsequent replay.
            row.update({"request_digest": self.parameters[-1]["request_digest"],
                        "created_by": self.parameters[-1]["principal_id"],
                        "resource_type": rendered.split()[2]})
        return _Result(row)


def _verified_actor(tenant_id: UUID, *, principal_id: UUID | None = None) -> object:
    principal_id = principal_id or uuid4()
    session = RecordingSession([])
    actor = _principal_verifier(session).verify(
        _authentication_assertion(tenant_id=tenant_id, principal_id=principal_id)
    )
    assert "transaction_isolation" in session.statements[0]
    assert "public.verify_control_plane_principal" in session.statements[1]
    assert all("SET LOCAL" not in statement for statement in session.statements)
    return actor


def _natural_values(resource_type: str) -> dict[str, object]:
    values: dict[str, object] = {}
    for column in EXPECTED_NATURAL_COLUMNS[resource_type]:
        if column in {"subject_id", "owner_subject_id"}:
            values[column] = uuid4()
        elif column == "resource_kind":
            values[column] = RESOURCE_KINDS[resource_type]
        else:
            values[column] = f"{resource_type}-{column}"
    return values


def _version_row(
    *, tenant_id: UUID, resource_id: UUID, version: int, status: str = "DRAFT"
) -> dict[str, object]:
    return {
        "id": uuid4(),
        "tenant_id": tenant_id,
        "resource_id": resource_id,
        "version": version,
        "status": status,
        "digest": "a" * 64,
        "natural_key": "approver",
        "audit_event_id": uuid4(),
        "outbox_event_id": uuid4(),
        "payload": {"schema_version": "1.0"},
    }


def _resource_ref(resource_type: str, resource_id: UUID) -> object:
    return kernel_contracts.ResourceRef(resource_type=resource_type, resource_id=resource_id)


def test_verifier_accepts_only_audience_and_issuer_validated_server_assertions() -> None:
    """Raw UUID arguments and untrusted issuer/audience claims must never mint authority."""
    tenant_id = uuid4()
    principal_id = uuid4()
    session = RecordingSession([])
    verifier = _principal_verifier(session)

    actor = verifier.verify(
        _authentication_assertion(tenant_id=tenant_id, principal_id=principal_id)
    )

    assert actor.tenant_id == tenant_id
    assert actor.principal_id == principal_id
    assert "transaction_isolation" in session.statements[0]
    assert "public.verify_control_plane_principal" in session.statements[1]

    with pytest.raises(TypeError):
        verifier.verify(  # type: ignore[call-arg]
            tenant_id=tenant_id,
            principal_id=principal_id,
            correlation_id=uuid4(),
        )
    for issuer, audience in (
        ("https://attacker.invalid", AUTH_AUDIENCE),
        (AUTH_ISSUER, "another-service"),
    ):
        with pytest.raises(cp.AuthenticationAssertionError):
            verifier.verify(
                _authentication_assertion(
                    tenant_id=tenant_id,
                    principal_id=principal_id,
                    issuer=issuer,
                    audience=audience,
                )
            )


@pytest.mark.parametrize("impersonation", ["same-tenant", "cross-tenant"])
def test_signed_assertion_cannot_be_changed_to_impersonate_another_subject(
    impersonation: str,
) -> None:
    """Changing either authenticated UUID while retaining proof must fail before SQL."""
    tenant_id = uuid4()
    assertion = _authentication_assertion(tenant_id=tenant_id, principal_id=uuid4())
    if impersonation == "same-tenant":
        forged = replace(assertion, principal_id=uuid4())
    else:
        forged = replace(assertion, tenant_id=uuid4(), principal_id=uuid4())
    session = RecordingSession([])

    with pytest.raises(cp.AuthenticationAssertionError):
        _principal_verifier(session).verify(forged)

    assert session.statements == []


def test_verifier_resolves_an_enabled_allowed_tenant_subject_before_any_guc_write() -> None:
    """Writing a GUC before the authoritative subject lookup would trust raw claims."""
    tenant_id = uuid4()
    principal_id = uuid4()
    session = RecordingSession([])

    actor = _principal_verifier(session).verify(
        _authentication_assertion(tenant_id=tenant_id, principal_id=principal_id)
    )

    assert type(actor).__name__ == "VerifiedPrincipal"
    assert "transaction_isolation" in session.statements[0]
    assert "public.verify_control_plane_principal" in session.statements[1]
    assert all("SET LOCAL" not in statement for statement in session.statements)


@pytest.mark.parametrize("case", ["unknown", "disabled", "wrong-tenant", "employee"])
def test_verifier_fails_closed_when_the_platform_subject_is_not_allowed(case: str) -> None:
    """Unknown, disabled, wrong-tenant, and employee subjects cannot acquire repository authority."""
    del case
    session = RecordingSession([], verification_allowed=False)

    with pytest.raises(cp.PrincipalVerificationError):
        _principal_verifier(session).verify(
            _authentication_assertion(tenant_id=uuid4(), principal_id=uuid4())
        )

    assert all("SET LOCAL" not in statement for statement in session.statements)


def test_verified_principal_cannot_be_issued_by_a_repository_caller() -> None:
    """A public dataclass constructor would recreate the rejected raw-claim entry point."""
    with pytest.raises(TypeError):
        cp.VerifiedPrincipal(  # type: ignore[call-arg]
            tenant_id=uuid4(), principal_id=uuid4(), correlation_id=uuid4()
        )


def test_repository_rejects_an_unverified_actor_before_setting_transaction_context() -> None:
    """Duck-typed UUID claims must not reach authoritative PostgreSQL GUCs."""
    session = RecordingSession([])
    repository = cp.ControlPlaneRepository._for_persistence_owner(session)

    with pytest.raises(TypeError, match="VerifiedPrincipal"):
        repository.impact(_resource_ref("dynamic_roles", uuid4()), object())

    assert session.statements == []


def test_repository_rechecks_a_verified_principal_before_each_guc_write() -> None:
    """A subject disabled after issuance must fail before stale authority reaches a GUC."""
    tenant_id = uuid4()
    actor = _verified_actor(tenant_id)
    session = RecordingSession([], verification_allowed=False)

    with pytest.raises(cp.PrincipalVerificationError):
        cp.ControlPlaneRepository._for_persistence_owner(session).impact(
            _resource_ref("dynamic_roles", uuid4()), actor
        )

    assert "transaction_isolation" in session.statements[0]
    assert "verify_control_plane_principal" in session.statements[1]
    assert all("SET LOCAL" not in statement for statement in session.statements)


@pytest.mark.parametrize("resource_type", sorted(EXPECTED_NATURAL_COLUMNS))
def test_create_draft_supplies_every_non_null_natural_column(resource_type: str) -> None:
    """Omitting any mapped natural value makes the real PostgreSQL insert invalid."""
    tenant_id = uuid4()
    resource_id = uuid4()
    actor = _verified_actor(tenant_id)
    created = _version_row(tenant_id=tenant_id, resource_id=resource_id, version=1)
    session = RecordingSession([None, created])

    result = cp.ControlPlaneRepository._for_persistence_owner(session).create_draft(
        cp.DraftResource(
            resource=_resource_ref(resource_type, resource_id),
            natural_values=_natural_values(resource_type),
            payload=cp.PAYLOAD_MODELS[resource_type](),
            idempotency_key=f"create-{resource_type}",
        ),
        actor,
    )

    insert_statement = next(statement for statement in session.statements if statement.startswith("INSERT INTO"))
    assert result.status == "DRAFT"
    for column in EXPECTED_NATURAL_COLUMNS[resource_type]:
        assert column in insert_statement
        assert column in session.parameters[-1]
    assert session.parameters[-1]["idempotency_operation"] == "create_draft"


def test_create_draft_rejects_missing_or_extra_natural_values() -> None:
    """A generic natural key cannot silently stand in for a typed table mapping."""
    with pytest.raises(ValueError, match="natural values"):
        cp.DraftResource(
            resource=_resource_ref("user_profiles", uuid4()),
            natural_values={"profile_key": "default"},
            payload=cp.UserProfilePayload(),
            idempotency_key="missing-subject",
        )
    with pytest.raises(ValueError, match="natural values"):
        cp.DraftResource(
            resource=_resource_ref("dynamic_roles", uuid4()),
            natural_values={"role_code": "approver", "wrong": "value"},
            payload=cp.DynamicRolePayload(),
            idempotency_key="extra-column",
        )


@pytest.mark.parametrize("resource_type", sorted(EXPECTED_NATURAL_COLUMNS))
def test_every_resource_has_a_distinct_versioned_allow_list_payload_schema(
    resource_type: str,
) -> None:
    """A generic JSON object or deny-list cannot establish a table's storage authority."""
    model = cp.PAYLOAD_MODELS[resource_type]
    schema = model.model_json_schema()

    assert schema["additionalProperties"] is False
    assert schema["properties"]["schema_version"]["const"] == "1.0"
    assert len(set(cp.PAYLOAD_MODELS.values())) == len(EXPECTED_NATURAL_COLUMNS)
    typed_payload = model()
    cp.DraftResource(
        resource=_resource_ref(resource_type, uuid4()),
        natural_values=_natural_values(resource_type),
        payload=typed_payload,
        idempotency_key=f"typed-{resource_type}",
    )

    for prohibited in (
        {"credential": "opaque"},
        {"execution": {"id": "run-1"}},
        {"decision": {"approval": True}},
        {"authorization": {"roles": ["admin"]}},
        {"metadata": {"nested": {"accessToken": "opaque"}}},
    ):
        with pytest.raises(ValueError):
            model.model_validate(prohibited)


def test_payload_model_for_one_resource_cannot_be_routed_to_another_table() -> None:
    """Distinct schemas must remain bound to their owning resource mapping."""
    with pytest.raises(TypeError, match="payload model"):
        cp.DraftResource(
            resource=_resource_ref("identity_links", uuid4()),
            natural_values=_natural_values("identity_links"),
            payload=cp.PAYLOAD_MODELS["my_work_view_state"](),
            idempotency_key="wrong-payload-model",
        )


@pytest.mark.parametrize("resource_type", sorted(EXPECTED_NATURAL_COLUMNS))
def test_every_resource_payload_schema_rejects_nested_authority_state(resource_type: str) -> None:
    """JSON payloads cannot absorb token, session, Runtime, employee, Artifact, Approval, or projection authority."""
    prohibited_payloads = (
        {"accessToken": "token"},
        {"nested": {"refresh_token": "token"}},
        {"session": {"id": "s-1"}},
        {"secretRef": "vault://x"},
        {"run_id": "r-1"},
        {"leaseEpoch": 2},
        {"checkpoint": "c-1"},
        {"employee": {"id": "e-1"}},
        {"artifact_id": "a-1"},
        {"approval": {"id": "p-1"}},
        {"projection": {"policy_watermark": "w-1"}},
    )
    model = cp.PAYLOAD_MODELS[resource_type]
    for payload in prohibited_payloads:
        with pytest.raises(ValueError):
            model.model_validate(payload)


def test_create_draft_replays_the_original_result_for_the_same_operation_key() -> None:
    """A retried create must not create a second version or depend on a constraint error."""
    tenant_id = uuid4()
    resource_id = uuid4()
    actor = _verified_actor(tenant_id)
    original = _version_row(tenant_id=tenant_id, resource_id=resource_id, version=1)
    session = RecordingSession([None, original, original])
    repository = cp.ControlPlaneRepository._for_persistence_owner(session)
    command = cp.DraftResource(
        resource=_resource_ref("dynamic_roles", resource_id),
        natural_values={"role_code": "approver"},
        payload=cp.DynamicRolePayload(display_name="Approver"),
        idempotency_key="create-role-1",
    )

    first = repository.create_draft(command, actor)
    replay = repository.create_draft(command, actor)

    assert replay == first
    inserts = [statement for statement in session.statements if statement.startswith("INSERT INTO dynamic_roles")]
    assert len(inserts) == 1
    assert sum("pg_advisory_xact_lock" in statement for statement in session.statements) == 6


def test_publish_is_bound_to_its_typed_resource_and_rejects_other_actions() -> None:
    """A cross-table union or ignored action can publish the wrong lifecycle resource."""
    tenant_id = uuid4()
    actor = _verified_actor(tenant_id)
    session = RecordingSession([])
    repository = cp.ControlPlaneRepository._for_persistence_owner(session)
    command = kernel_contracts.LifecycleCommand(
        resource=_resource_ref("tenant_configs", uuid4()),
        expected_version=1,
        action="retire",
        idempotency_key="retire-config-1",
    )

    with pytest.raises(ValueError, match="publish action"):
        repository.publish(command, actor)

    assert session.statements == []


def test_publish_queries_and_writes_only_the_typed_resource_table() -> None:
    """Caller-controlled UUID collisions must not route through arbitrary resource tables."""
    tenant_id = uuid4()
    resource_id = uuid4()
    actor = _verified_actor(tenant_id)
    current = _version_row(tenant_id=tenant_id, resource_id=resource_id, version=1)
    published = _version_row(
        tenant_id=tenant_id, resource_id=resource_id, version=2, status="PUBLISHED"
    )
    session = RecordingSession([None, current, published])
    impact_digest = hashlib.sha256(
        json.dumps(
            {"resource_type": "tenant_configs", "resource_id": str(resource_id), "version": 1,
             "status": "DRAFT", "digest": "a" * 64,
             "dependency_digest": hashlib.sha256(b'{"forward":[],"reverse":[]}').hexdigest()},
            sort_keys=True,
            separators=(",", ":"),
        ).encode("utf-8")
    ).hexdigest()

    result = cp.ControlPlaneRepository._for_persistence_owner(session).publish(
        kernel_contracts.LifecycleCommand(
            resource=_resource_ref("tenant_configs", resource_id),
            expected_version=1,
            action="publish",
            impact_digest=impact_digest,
            idempotency_key="publish-config-1",
        ),
        actor,
    )

    resource_queries = [
        statement
        for statement in session.statements
        if ":resource_id" in statement and "idempotency_operation" not in statement
    ]
    query_text = " ".join(resource_queries)
    assert result.status == "PUBLISHED"
    assert "INSERT INTO tenant_configs" in session.statements[-1]
    assert "UNION ALL" not in query_text
    assert "FROM dynamic_roles" not in query_text
    assert session.parameters[-1]["idempotency_operation"] == "publish"


@pytest.mark.parametrize("source_status", ["PUBLISHED", "RETIRED", "REVOKED", "ARCHIVED"])
def test_publish_rejects_every_non_draft_source_with_a_typed_conflict(
    source_status: str,
) -> None:
    """Publish is exactly DRAFT -> PUBLISHED, never a generic version successor."""
    tenant_id = uuid4()
    resource_id = uuid4()
    actor = _verified_actor(tenant_id)
    current = _version_row(
        tenant_id=tenant_id,
        resource_id=resource_id,
        version=2,
        status=source_status,
    )
    session = RecordingSession([None, current])

    with pytest.raises(cp.LifecycleConflict) as raised:
        cp.ControlPlaneRepository._for_persistence_owner(session).publish(
            kernel_contracts.LifecycleCommand(
                resource=_resource_ref("dynamic_roles", resource_id),
                expected_version=2,
                action="publish",
                impact_digest="a" * 64,
                idempotency_key=f"reject-{source_status.lower()}",
            ),
            actor,
        )

    assert raised.value.source_status == source_status
    assert raised.value.required_status == "DRAFT"
    assert not any(statement.startswith("INSERT INTO dynamic_roles") for statement in session.statements)


def test_revise_creates_the_next_draft_with_an_immutable_predecessor() -> None:
    """Changing an existing version in place would break the immutable predecessor chain."""
    tenant_id = uuid4()
    resource_id = uuid4()
    actor = _verified_actor(tenant_id)
    current = _version_row(
        tenant_id=tenant_id, resource_id=resource_id, version=2, status="PUBLISHED"
    )
    revised = _version_row(tenant_id=tenant_id, resource_id=resource_id, version=3)
    session = RecordingSession([None, current, revised])

    result = cp.ControlPlaneRepository._for_persistence_owner(session).revise(
        cp.RevisionCommand(
            resource=_resource_ref("dynamic_roles", resource_id),
            expected_version=2,
            payload=cp.DynamicRolePayload(display_name="Approver v2"),
            idempotency_key="revise-role-2",
        ),
        actor,
    )

    assert result.version == 3
    assert result.status == "DRAFT"
    statement = session.statements[-1]
    assert "previous_version_id" in statement
    assert "version + 1" in statement
    assert session.parameters[-1]["status"] == "DRAFT"
    assert session.parameters[-1]["idempotency_operation"] == "revise"


def test_impact_uses_the_latest_version_of_only_the_typed_resource() -> None:
    """Hard-coding version one makes impact confirmation stale after the first revision."""
    tenant_id = uuid4()
    resource_id = uuid4()
    actor = _verified_actor(tenant_id)
    current = _version_row(tenant_id=tenant_id, resource_id=resource_id, version=4)
    session = RecordingSession([current])

    report = cp.ControlPlaneRepository._for_persistence_owner(session).impact(
        _resource_ref("tenant_configs", resource_id), actor
    )

    assert report.resource.resource_type == "tenant_configs"
    assert any("ORDER BY version DESC LIMIT 1" in statement and "FROM tenant_configs" in statement
               for statement in session.statements)


@pytest.mark.parametrize("resource_type", sorted(EXPECTED_NATURAL_COLUMNS))
def test_every_control_plane_resource_sets_fresh_context_for_each_pooled_borrower(
    resource_type: str,
) -> None:
    """Every repository operation must establish fresh transaction-local canonical context."""
    tenant_a = uuid4()
    tenant_b = uuid4()
    session = RecordingSession([None, None])
    repository = cp.ControlPlaneRepository._for_persistence_owner(session)

    with pytest.raises(cp.NotFound):
        repository.impact(_resource_ref(resource_type, uuid4()), _verified_actor(tenant_a))
    with pytest.raises(cp.NotFound):
        repository.impact(_resource_ref(resource_type, uuid4()), _verified_actor(tenant_b))

    set_statements = [statement for statement in session.statements if statement.startswith("SET LOCAL")]
    assert len(set_statements) == 12  # fresh verification before and after lock acquisition
    assert "app.current_tenant_id" not in " ".join(set_statements)
