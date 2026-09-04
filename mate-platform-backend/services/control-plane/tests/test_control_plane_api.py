"""API trust-boundary regressions; external protocol replies use isolated fixtures."""

import importlib.util
import sys
from pathlib import Path

import httpx
import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))


def security_module():
    assert importlib.util.find_spec("mate_control_plane.services") is not None, (
        "API security boundary is absent"
    )
    return importlib.import_module("mate_control_plane.services.security")


def test_connector_identity_requires_current_supabase_and_same_instance_proof():
    security = security_module()

    def provider(request):
        if request.url.path == "/auth/v1/user":
            return httpx.Response(
                200, json={"id": "human-external", "user_metadata": {"role": "admin"}}
            )
        return httpx.Response(
            200,
            json={
                "active": True,
                "iss": "https://id.test",
                "aud": "control-plane",
                "human_subject": "human-external",
                "host_instance_id": "connector-a",
                "host_audience": "codex",
                "exp": 4102444800,
                "cnf": {"x5t#S256": "certificate-a"},
            },
        )

    auth = security.IdentityAdapter(
        client=httpx.Client(transport=httpx.MockTransport(provider)),
        supabase_url="https://auth.test",
        supabase_key="test-only",
        introspection_url="https://id.test/token/introspect",
        issuer="https://id.test",
        client_id="control-plane",
        client_secret="test-only",
    )
    identity = auth.authenticate(
        "human-token", "connector-token", "certificate-a", "codex"
    )
    assert identity.external_subject == "human-external"
    assert identity.host_instance_id == "connector-a"
    assert not hasattr(identity, "roles")
    with pytest.raises(security.ControlPlaneError) as error:
        auth.authenticate("human-token", "connector-token", "certificate-b", "codex")
    assert error.value.code == "POLICY_DENIED"


def test_external_identity_failure_is_typed_and_never_uses_local_fallback():
    security = security_module()
    auth = security.IdentityAdapter(
        client=httpx.Client(
            transport=httpx.MockTransport(lambda _: httpx.Response(503))
        ),
        supabase_url="https://auth.test",
        supabase_key="test-only",
        introspection_url="https://id.test/token/introspect",
        issuer="https://id.test",
        client_id="control-plane",
        client_secret="test-only",
    )
    with pytest.raises(security.ControlPlaneError) as error:
        auth.authenticate("human-token", "connector-token", "certificate-a", "codex")
    assert error.value.status == 503
    assert error.value.code == "CAPABILITY_UNAVAILABLE"
    assert error.value.availability_code == "IDENTITY_UNAVAILABLE"


def test_public_role_proposal_uses_pinned_permissions_not_caller_authority():
    from mate_control_plane.domain import control_plane as cp
    from pydantic import ValidationError

    payload = {
        "schema_version": "1.1",
        "display_name": "Reader",
        "permission_refs": [
            {
                "resource_id": "00000000-0000-0000-0000-000000000001",
                "version": 2,
                "digest": "a" * 64,
            }
        ],
    }
    import json

    role = cp.RoleProposalPayload.model_validate_json(json.dumps(payload))
    assert role.permission_refs[0].version == 2
    for name in ("tenant_id", "human_id", "granted_scopes", "policy_watermark"):
        with pytest.raises(ValidationError):
            cp.RoleProposalPayload.model_validate_json(
                json.dumps({**payload, name: "untrusted"})
            )
    with pytest.raises(ValidationError):
        cp.RoleProposalPayload.model_validate_json(
            json.dumps(
                {
                    **payload,
                    "permission_refs": [
                        {
                            "resource_id": "00000000-0000-0000-0000-000000000001",
                            "version": 0,
                            "digest": "a" * 64,
                        }
                    ],
                }
            )
        )


@pytest.mark.parametrize(
    "changed",
    [
        {"active": False},
        {"active": "true"},
        {"iss": "https://other.test"},
        {"aud": "runtime"},
        {"human_subject": "another-human"},
        {"host_audience": "hermes"},
        {"exp": 1},
        {"exp": True},
        {"exp": "4102444800"},
        {"cnf": {}},
        {"host_instance_id": ""},
        {"host_instance_id": "connector-b", "cnf": {"x5t#S256": "certificate-b"}},
    ],
)
def test_stale_malformed_or_other_connector_proof_is_denied(changed):
    security = security_module()
    proof = {
        "active": True,
        "iss": "https://id.test",
        "aud": "control-plane",
        "human_subject": "human-external",
        "host_instance_id": "connector-a",
        "host_audience": "codex",
        "exp": 4102444800,
        "cnf": {"x5t#S256": "certificate-a"},
        **changed,
    }

    def provider(request):
        return httpx.Response(
            200,
            json={"id": "human-external"}
            if request.url.path == "/auth/v1/user"
            else proof,
        )

    auth = security.IdentityAdapter(
        client=httpx.Client(transport=httpx.MockTransport(provider)),
        supabase_url="https://auth.test",
        supabase_key="test-only",
        introspection_url="https://id.test/token/introspect",
        issuer="https://id.test",
        client_id="control-plane",
        client_secret="test-only",
    )
    with pytest.raises(security.ControlPlaneError) as error:
        auth.authenticate("human-token", "connector-token", "certificate-a", "codex")
    assert error.value.status == 403
    assert error.value.code == "POLICY_DENIED"


@pytest.mark.parametrize(
    "status,body,expected", [(401, {}, 401), (200, [], 503), (200, {"id": None}, 401)]
)
def test_revoked_or_malformed_supabase_identity_cannot_bootstrap(
    status, body, expected
):
    security = security_module()
    auth = security.IdentityAdapter(
        client=httpx.Client(
            transport=httpx.MockTransport(lambda _: httpx.Response(status, json=body))
        ),
        supabase_url="https://auth.test",
        supabase_key="test-only",
        introspection_url="https://id.test/token/introspect",
        issuer="https://id.test",
        client_id="control-plane",
        client_secret="test-only",
    )
    with pytest.raises(security.ControlPlaneError) as error:
        auth.authenticate("human-token", "connector-token", "certificate-a", "codex")
    assert error.value.status == expected
